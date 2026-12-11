// Photos and videos a business uploads for its social media posts.
// Safety rules (security checklist: uploads):
// - The real file type is read from the file's first bytes, not trusted from its name.
// - Size limits: 8 MB for photos, 50 MB for videos.
// - Files are saved under random names and are never served back or run by this server.
// WHERE FILES GO:
// - Cloud storage (Cloudflare R2) when the four R2_ settings are filled in. Files survive
//   restarts, and platforms like Instagram get a short-lived private link to fetch them.
// - Otherwise the data folder on this computer (fine for testing; Render wipes it on restart).
// fs: read and write files.
import fs from 'node:fs';
// path: join folder and file names safely.
import path from 'node:path';
// crypto: make random ids for file names.
import crypto from 'node:crypto';
// AwsClient: signs requests to R2 (R2 speaks the same language as Amazon S3).
import { AwsClient } from 'aws4fetch';
// The data folder, and load/save for the list of uploads.
import { DATA_DIR, load, save } from './store.js';

// The biggest photo we accept (8 MB).
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
// The biggest video we accept (50 MB).
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
// The folder where uploads are kept when there is no cloud storage.
const uploadDir = () => path.join(DATA_DIR, 'uploads');

// ---------- Cloud storage (Cloudflare R2) settings ----------

// Read the R2 settings from the environment (read each time, so tests can change them).
function r2Config() {
  // The Cloudflare account id (from the R2 page in the Cloudflare dashboard).
  const accountId = process.env.R2_ACCOUNT_ID || '';
  // The R2 API token's "Access Key ID".
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
  // The R2 API token's "Secret Access Key" (a secret: only ever in .env or Render's settings).
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
  // The bucket (storage box) name, e.g. orikella-uploads.
  const bucket = process.env.R2_BUCKET || '';
  // Any of the four missing: no cloud storage, use the local folder.
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  // R2's address for this account (R2_ENDPOINT can replace it, only used by the tests).
  const endpoint = (process.env.R2_ENDPOINT || `https://${accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, '');
  // Hand back everything needed to talk to R2.
  return { accessKeyId, secretAccessKey, bucket, endpoint };
}

// "r2" when cloud storage is set up, "local" otherwise (shown on the dashboard's status).
export const storageMode = () => (r2Config() ? 'r2' : 'local');

// The signing helper for R2 requests ("auto" is the region name R2 expects).
const r2Client = (cfg) => new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: 's3', region: 'auto' });

// The web address of one file inside the bucket.
// The file name is our own random id plus its type, so it never contains anything a user typed.
const r2Address = (cfg, m) => `${cfg.endpoint}/${cfg.bucket}/uploads/${m.id}.${m.ext}`;

// An error that means "our storage failed" (the server answers 502), not "your file is wrong" (400).
function storageError(what, res) {
  // Log the details for the admin (status code only: never the keys).
  console.error(`[media] R2 ${what} failed: HTTP ${res?.status ?? 'no answer'}`);
  // A plain message for the owner.
  const err = new Error('Could not save the file to cloud storage. Please try again in a minute.');
  // Mark it as a storage problem.
  err.status = 502;
  // Hand back the error so the caller can throw it.
  return err;
}

// ---------- File type check ----------

// Work out the real type of a file from its first bytes. Returns null for anything we don't accept.
export function sniffType(buf) {
  // Too short to be a real photo or video.
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG photos start with FF D8 FF.
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
  // PNG photos start with 89 "PNG".
  if (buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { kind: 'image', mime: 'image/png', ext: 'png' };
  // WebP photos start with "RIFF", then 4 size bytes, then "WEBP".
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp', ext: 'webp' };
  // MP4 and MOV videos have "ftyp" at byte 4.
  if (buf.toString('latin1', 4, 8) === 'ftyp') {
    // The "brand" right after it tells MOV (qt) apart from MP4.
    const brand = buf.toString('latin1', 8, 12);
    // iPhone-style .mov video.
    if (brand === 'qt  ') return { kind: 'video', mime: 'video/quicktime', ext: 'mov' };
    // Everything else with ftyp (isom, mp42, avc1...) is treated as MP4, except HEIC photos, which platforms reject.
    if (!/^(heic|heix|mif1|avif)/.test(brand)) return { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  // Anything else (PDFs, programs, HEIC, GIF...) is refused.
  return null;
}

// ---------- Save, find, link and delete ----------

// Save one uploaded file for a business. buf = the raw file bytes, originalName = its name (only shown, never used as a path).
export async function saveMedia(businessId, buf, originalName = '') {
  // Find out what it really is.
  const type = sniffType(buf);
  // Not a photo or video we accept: refuse.
  if (!type) throw new Error('Only JPG, PNG or WebP photos and MP4 or MOV videos can be uploaded.');
  // The size limit for this kind of file.
  const max = type.kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  // Too big: refuse.
  if (buf.length > max) throw new Error(`That ${type.kind === 'image' ? 'photo' : 'video'} is too big (max ${max / 1024 / 1024} MB).`);
  // The record we keep about it (the original name is cleaned and only used for display).
  const media = {
    // A random id; it is also the file name, so nobody can choose where the file goes.
    id: crypto.randomUUID(),
    // Which business uploaded it.
    businessId,
    // "image" or "video".
    kind: type.kind,
    // Its real type, e.g. image/jpeg.
    mime: type.mime,
    // Its file ending, e.g. jpg.
    ext: type.ext,
    // Its size in bytes.
    size: buf.length,
    // Where the file is kept: "r2" (cloud) or "local" (this computer).
    storage: storageMode(),
    // The original name with odd characters removed (for display only).
    name: String(originalName).replace(/[^\w .()-]/g, '').slice(0, 80) || `upload.${type.ext}`,
    // When it was uploaded.
    createdAt: new Date().toISOString(),
  };
  // The R2 settings (null = no cloud storage).
  const cfg = r2Config();
  // Cloud storage is set up:
  if (cfg) {
    // the upload request, so we can tell a network failure apart from a refusal,
    let res;
    try {
      // send the file to R2 (signed with our key, so only we can write to the bucket),
      res = await r2Client(cfg).fetch(r2Address(cfg, media), {
        // PUT = "store this file at this address".
        method: 'PUT',
        // The file's bytes.
        body: buf,
        // Its real type, so platforms read it correctly when they fetch it.
        headers: { 'Content-Type': type.mime },
      });
    } catch {
      // R2 couldn't be reached at all.
      throw storageError('upload', null);
    }
    // R2 answered with an error (wrong key, missing bucket...): refuse.
    if (!res.ok) throw storageError('upload', res);
  } else {
    // No cloud storage: make sure the local uploads folder exists,
    fs.mkdirSync(uploadDir(), { recursive: true });
    // and write the file there as "<random id>.<real type>".
    fs.writeFileSync(path.join(uploadDir(), `${media.id}.${media.ext}`), buf);
  }
  // Add it to the list of uploads (only after the file was saved).
  save('social_media', [...load('social_media', []), media]);
  // Hand back the record.
  return media;
}

// One upload record by id (null if unknown).
export function getMedia(id) {
  // Find the record with this id in the saved list.
  return load('social_media', []).find((m) => m.id === id) || null;
}

// A private, short-lived link to one file in R2, for a platform (e.g. Instagram) to download it.
// The link stops working after `seconds` (1 hour by default) and only allows reading that one file.
// Returns null for files kept on this computer (they have no public link).
export async function mediaLink(media, seconds = 3600) {
  // The R2 settings.
  const cfg = r2Config();
  // No cloud storage, or the file was saved before R2 was set up: no link.
  if (!cfg || media?.storage !== 'r2') return null;
  // The file's address, with how long the link lasts (between 1 minute and 7 days, R2's limits).
  const url = new URL(r2Address(cfg, media));
  // How long the link works, in seconds.
  url.searchParams.set('X-Amz-Expires', String(Math.min(Math.max(Math.round(seconds), 60), 604_800)));
  // Sign the address itself ("query signing"), so the platform needs no key to use it.
  const signed = await r2Client(cfg).sign(url, { method: 'GET', aws: { signQuery: true } });
  // Hand back the finished link.
  return signed.url;
}

// Read the raw bytes of one uploaded photo or video (from local disk or from its signed R2 link).
// Used by platforms like YouTube and TikTok that receive the video bytes directly.
export async function readMediaBytes(media, link = null) {
  // Cloud storage: download from the short-lived signed R2 link.
  if (media?.storage === 'r2') {
    // Make sure we have a link.
    if (!link) throw new Error('Could not read the uploaded video from cloud storage.');
    // Download the file bytes with a 2-minute timeout.
    const res = await fetch(link, { signal: AbortSignal.timeout(120_000) });
    // Failed download: refuse cleanly.
    if (!res.ok) throw new Error(`Could not fetch the video from cloud storage (HTTP ${res.status}).`);
    // Hand back the bytes as a Node Buffer.
    return Buffer.from(await res.arrayBuffer());
  }
  // Local disk: check the file still exists and read it.
  const filePath = path.join(uploadDir(), `${media.id}.${media.ext}`);
  if (!fs.existsSync(filePath)) throw new Error('The uploaded video file was not found. Please upload it again.');
  // Return the raw bytes.
  return fs.readFileSync(filePath);
}

// Delete every upload of one business (used when the demo hotel is reset).
export async function deleteMediaFor(businessId) {
  // Load the list of uploads.
  const all = load('social_media', []);
  // This business's uploads.
  const mine = all.filter((x) => x.businessId === businessId);
  // Remove their records first, so they disappear from the dashboard straight away.
  save('social_media', all.filter((x) => x.businessId !== businessId));
  // The R2 settings (null = no cloud storage).
  const cfg = r2Config();
  // For each of this business's files:
  for (const m of mine) {
    // Kept in R2 (and R2 is set up):
    if (m.storage === 'r2' && cfg) {
      try {
        // ask R2 to delete it,
        const res = await r2Client(cfg).fetch(r2Address(cfg, m), { method: 'DELETE' });
        // and log (but don't stop) if R2 refused.
        if (!res.ok) console.error(`[media] R2 delete failed: HTTP ${res.status}`);
      } catch {
        // R2 couldn't be reached: log it and carry on with the next file.
        console.error('[media] R2 delete failed: no answer');
      }
    } else {
      // Kept on this computer: delete the file (ignore it if it's already gone).
      fs.rmSync(path.join(uploadDir(), `${m.id}.${m.ext}`), { force: true });
    }
  }
}
