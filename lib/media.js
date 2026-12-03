// Photos and videos a business uploads for its social media posts.
// Safety rules (security checklist: uploads):
// - The real file type is read from the file's first bytes, not trusted from its name.
// - Size limits: 8 MB for photos, 50 MB for videos.
// - Files are saved under random names in the data folder and are never served back or run.
// NOTE: hosts like Render wipe their disk on restart, so before real posting these files
// must move to cloud storage (e.g. Cloudflare R2). Fine for test mode.
// fs: read and write files. path: build file paths. crypto: random names.
import fs from 'node:fs';
// path: join folder and file names safely.
import path from 'node:path';
// crypto: make random ids for file names.
import crypto from 'node:crypto';
// The data folder, and load/save for the list of uploads.
import { DATA_DIR, load, save } from './store.js';

// The biggest photo we accept (8 MB).
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
// The biggest video we accept (50 MB).
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
// The folder where uploads are kept.
const uploadDir = () => path.join(DATA_DIR, 'uploads');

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

// Save one uploaded file for a business. buf = the raw file bytes, originalName = its name (only shown, never used as a path).
export function saveMedia(businessId, buf, originalName = '') {
  // Find out what it really is.
  const type = sniffType(buf);
  // Not a photo or video we accept: refuse.
  if (!type) throw new Error('Only JPG, PNG or WebP photos and MP4 or MOV videos can be uploaded.');
  // The size limit for this kind of file.
  const max = type.kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  // Too big: refuse.
  if (buf.length > max) throw new Error(`That ${type.kind === 'image' ? 'photo' : 'video'} is too big (max ${max / 1024 / 1024} MB).`);
  // A random id; it is also the file name, so nobody can choose where the file goes.
  const id = crypto.randomUUID();
  // Make sure the uploads folder exists.
  fs.mkdirSync(uploadDir(), { recursive: true });
  // Write the file as "<random id>.<real type>".
  fs.writeFileSync(path.join(uploadDir(), `${id}.${type.ext}`), buf);
  // The record we keep about it (the original name is cleaned and only used for display).
  const media = {
    // Its random id (also its file name).
    id,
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
    // The original name with odd characters removed (for display only).
    name: String(originalName).replace(/[^\w .()-]/g, '').slice(0, 80) || `upload.${type.ext}`,
    // When it was uploaded.
    createdAt: new Date().toISOString(),
  };
  // Add it to the list of uploads.
  save('social_media', [...load('social_media', []), media]);
  // Hand back the record.
  return media;
}

// One upload record by id (null if unknown).
export function getMedia(id) {
  // Find the record with this id in the saved list.
  return load('social_media', []).find((m) => m.id === id) || null;
}

// Delete every upload of one business (used when the demo hotel is reset).
export function deleteMediaFor(businessId) {
  // Load the list of uploads.
  const all = load('social_media', []);
  // For each of this business's uploads:
  for (const m of all.filter((x) => x.businessId === businessId)) {
    // delete its file (ignore it if it's already gone).
    fs.rmSync(path.join(uploadDir(), `${m.id}.${m.ext}`), { force: true });
  }
  // Keep only the other businesses' uploads in the list.
  save('social_media', all.filter((x) => x.businessId !== businessId));
}
