// Ori Post, step 3: "post once, send to every platform you tick".
// The owner writes one post (caption + optional photo or video), ticks the platforms,
// and sends it now or schedules it. Pressing Send IS the owner's approval.
// TEST MODE: no platform is connected yet, so nothing is posted. Each platform gets a
// "test: not posted" result. Real posting is added per platform later (Meta first).
// crypto: random ids.
import crypto from 'node:crypto';
// load/save: read and write stored data.
import { load, save } from './store.js';
// Look up an uploaded photo or video, and make a short-lived link Meta can download it from.
import { getMedia, mediaLink } from './media.js';
// Real Facebook and Instagram posting (only when its settings are filled in).
import { isLive as isMetaLive, postToFacebook, postToInstagram } from './meta-publish.js';
// Real YouTube Shorts posting through the official YouTube Data API v3.
import { isYoutubeLive, postToYouTube } from './youtube-publish.js';
// Real TikTok posting through the official TikTok Content Posting API v2.
import { isTiktokLive, postToTikTok } from './tiktok-publish.js';

// True when any of the 4 platforms is configured for real posting for this business.
export function isPlatformLive(platform, businessId) {
  // Facebook and Instagram use Meta config.
  if (platform === 'facebook' || platform === 'instagram') return isMetaLive(platform, businessId);
  // YouTube uses Google OAuth config.
  if (platform === 'youtube') return isYoutubeLive(businessId);
  // TikTok uses TikTok OAuth config.
  if (platform === 'tiktok') return isTiktokLive(businessId);
  // Unknown platform.
  return false;
}

// Which business (if any) is live and on which of the 4 platforms.
export function allLiveSummary() {
  // The single business allowed to post for real.
  const businessId = process.env.SOCIAL_LIVE_BUSINESS || '';
  // Check all 4 platforms for that business.
  const platforms = businessId ? Object.keys(PLATFORMS).filter((p) => isPlatformLive(p, businessId)) : [];
  // Return the business id (if at least one platform is live) and its live platform keys.
  return { businessId: platforms.length ? businessId : '', platforms };
}

// The time now as text.
const now = () => new Date().toISOString();

// Each platform we can post to, with its rules. live = false here; isLive() decides per business at send time.
export const PLATFORMS = {
  // Facebook: text-only posts allowed, very long captions allowed.
  facebook: { label: 'Facebook', maxCaption: 63206, needsMedia: false, videoOnly: false, live: false, note: '' },
  // Instagram: needs a photo or video, captions up to 2,200 characters.
  instagram: { label: 'Instagram', maxCaption: 2200, needsMedia: true, videoOnly: false, live: false, note: 'Needs a photo or video.' },
  // TikTok: video only, captions up to 2,200 characters.
  tiktok: { label: 'TikTok', maxCaption: 2200, needsMedia: true, videoOnly: true, live: false, note: 'Video only. Posts stay private until TikTok approves the app.' },
  // YouTube Shorts: video only, description up to 5,000 characters.
  youtube: { label: 'YouTube Shorts', maxCaption: 5000, needsMedia: true, videoOnly: true, live: false, note: 'Video only. The first line becomes the title (max 100 characters).' },
};

// Platform info for the dashboard: labels, notes, limits, and which business (if any) posts for real.
export const platformInfo = (liveBusiness = '') => Object.fromEntries(Object.entries(PLATFORMS).map(([k, p]) => [k, {
  // The name shown on the pill.
  label: p.label,
  // The small note under the name.
  note: p.note,
  // True only when this platform is connected for the given business.
  live: Boolean(liveBusiness) && isPlatformLive(k, liveBusiness),
  // The caption length limit.
  maxCaption: p.maxCaption,
}]));

// Check a post against each chosen platform's rules. Returns a list of plain-English problems (empty = fine).
export function checkPost({ caption, media, platforms }) {
  // Problems found so far.
  const problems = [];
  // For each chosen platform:
  for (const key of platforms) {
    // its rules,
    const p = PLATFORMS[key];
    // a photo or video is required but missing,
    if (p.needsMedia && !media) problems.push(`${p.label} needs a ${p.videoOnly ? 'video' : 'photo or video'}.`);
    // only videos are allowed but a photo was chosen,
    else if (p.videoOnly && media && media.kind !== 'video') problems.push(`${p.label} only accepts videos, not photos.`);
    // the caption is too long for this platform,
    if (caption.length > p.maxCaption) problems.push(`The caption is too long for ${p.label} (max ${p.maxCaption} characters).`);
  }
  // YouTube's title (the caption's first line) can't be longer than 100 characters.
  if (platforms.includes('youtube') && caption.split('\n')[0].length > 100) problems.push('For YouTube, keep the first line (the title) under 100 characters.');
  // Instagram's API only takes JPG photos (not PNG or WebP).
  if (platforms.includes('instagram') && media?.kind === 'image' && media.mime && media.mime !== 'image/jpeg') problems.push('Instagram only accepts JPG photos. Please use a JPG.');
  // Instagram allows at most 30 hashtags.
  if (platforms.includes('instagram') && (caption.match(/#\w/g) || []).length > 30) problems.push('Instagram allows at most 30 hashtags.');
  // Hand back the list.
  return problems;
}

// Publish to one platform. Not connected for this business: only record that it WOULD have been posted.
async function publishTo(platform, post) {
  // No live connection for this platform and business: test result, nothing leaves the server.
  if (!isPlatformLive(platform, post.businessId)) return { status: 'test', note: 'Test mode: not posted', at: now() };
  // The full upload record (the post only keeps a summary).
  const media = post.media ? getMedia(post.media.id) : null;
  // The upload has been deleted since the post was made: refuse.
  if (post.media && !media) throw new Error('The photo or video was deleted. Please upload it again.');
  // A 1-hour private link Meta can download the file from (null if the file isn't in cloud storage).
  const link = media ? await mediaLink(media, 3600) : null;
  // Facebook and Instagram download media from a signed R2 link (YouTube/TikTok upload bytes directly).
  const needsRemoteLink = platform === 'facebook' || platform === 'instagram';
  if (needsRemoteLink && media && !link) throw new Error('Set up cloud storage (R2) so Facebook and Instagram can fetch the file.');
  // Post for real on the right platform (passing businessId so multi-client OAuth connections work).
  let r;
  if (platform === 'facebook') r = await postToFacebook({ caption: post.caption, media, link, businessId: post.businessId });
  else if (platform === 'instagram') r = await postToInstagram({ caption: post.caption, media, link, businessId: post.businessId });
  else if (platform === 'youtube') r = await postToYouTube({ caption: post.caption, media, link, businessId: post.businessId });
  else if (platform === 'tiktok') r = await postToTikTok({ caption: post.caption, media, link, businessId: post.businessId });
  else throw new Error(`Unsupported platform: ${platform}`);
  // Report success with the post's id and link.
  return { status: 'posted', note: 'Posted', postId: r.id, url: r.url, at: now() };
}

// Save one publish record (replace it if it exists, otherwise add it).
function savePublish(record) {
  // Load all records.
  const all = load('social_publish', []);
  // Find its position.
  const i = all.findIndex((x) => x.id === record.id);
  // Replace it, or add it at the end.
  if (i >= 0) all[i] = record; else all.push(record);
  // Save.
  save('social_publish', all);
}

// Send a post to all its platforms now, and record each platform's result.
async function sendNow(record) {
  // Mark it as sending.
  record.status = 'sending';
  // Save it so the dashboard shows "Sending".
  savePublish(record);
  // Try each platform, one after the other.
  for (const platform of record.platforms) {
    try {
      // Record that platform's result.
      record.results[platform] = await publishTo(platform, record);
    } catch (err) {
      // An error on one platform doesn't stop the others.
      record.results[platform] = { status: 'failed', note: String(err.message).slice(0, 200), at: now() };
    }
  }
  // How many platforms failed.
  const failed = record.platforms.filter((p) => record.results[p].status === 'failed').length;
  // All good = done, some failed = partly, all failed = failed.
  record.status = failed === 0 ? 'done' : failed < record.platforms.length ? 'partly' : 'failed';
  // Note when it was sent.
  record.sentAt = now();
  // Save the final result.
  savePublish(record);
  // Hand it back.
  return record;
}

// Create a post from the "New post" screen: send it now, or schedule it.
export async function createPublish(businessId, { caption, mediaId, platforms, scheduledAt } = {}) {
  // Clean the caption (max 5,000 characters; Facebook allows more, but nobody needs that).
  const text = String(caption || '').trim().slice(0, 5000);
  // Keep only platforms we know, without duplicates.
  const chosen = [...new Set(Array.isArray(platforms) ? platforms : [])].filter((p) => PLATFORMS[p]);
  // At least one platform must be ticked.
  if (!chosen.length) throw new Error('Tick at least one platform.');
  // The photo or video, if one was attached; it must belong to this business.
  const media = mediaId ? getMedia(mediaId) : null;
  // An unknown upload, or someone else's: refuse.
  if (mediaId && (!media || media.businessId !== businessId)) throw new Error('That upload was not found. Please upload it again.');
  // A post needs a caption or a photo/video.
  if (!text && !media) throw new Error('Write a caption or add a photo or video.');
  // Check every platform's rules (the full upload record, so the photo type can be checked).
  const problems = checkPost({ caption: text, media, platforms: chosen });
  // Any problem: refuse with all of them, so the owner can fix everything at once.
  if (problems.length) throw new Error(problems.join(' '));

  // A schedule time, if given:
  let when = null;
  // If the owner picked a time:
  if (scheduledAt) {
    // read it,
    const t = Date.parse(scheduledAt);
    // it must be a real time,
    if (Number.isNaN(t)) throw new Error('Pick a valid date and time.');
    // at least a minute from now,
    if (t < Date.now() + 60_000) throw new Error('Pick a time at least one minute from now, or choose Send now.');
    // and no more than 60 days ahead.
    if (t > Date.now() + 60 * 86_400_000) throw new Error('You can schedule up to 60 days ahead.');
    // Store it in a standard format.
    when = new Date(t).toISOString();
  }

  // The post record.
  const record = {
    // A random id for the post.
    id: crypto.randomUUID(),
    // Which business it belongs to.
    businessId,
    // The caption text.
    caption: text,
    // Only the safe facts about the upload are kept on the post.
    media: media ? { id: media.id, kind: media.kind, mime: media.mime, name: media.name, size: media.size } : null,
    // The platforms it goes to.
    platforms: chosen,
    // When to send it (empty = now).
    scheduledAt: when,
    // Waiting for its time, or about to be sent.
    status: when ? 'scheduled' : 'sending',
    // Each platform's result goes here.
    results: {},
    // When it was created.
    createdAt: now(),
  };
  // Scheduled: just save it; the scheduler sends it at the right time.
  if (when) { savePublish(record); return record; }
  // Otherwise send it straight away.
  return sendNow(record);
}

// A business's posts, newest first.
export function listPublish(businessId) {
  // Load all posts, keep this business's, newest first.
  return load('social_publish', []).filter((x) => x.businessId === businessId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// One post by id (null if unknown). Used by the server to check who owns it.
export function getPublish(id) {
  // Find the post with this id in the saved list.
  return load('social_publish', []).find((x) => x.id === id) || null;
}

// Cancel a scheduled post that hasn't gone out yet.
export function cancelPublish(id) {
  // Find it.
  const record = getPublish(id);
  // Unknown: nothing to cancel.
  if (!record) return null;
  // Only scheduled posts can be cancelled.
  if (record.status !== 'scheduled') throw new Error('Only scheduled posts can be cancelled.');
  // Cancel it and save.
  record.status = 'cancelled';
  // Save the change.
  savePublish(record);
  // Hand it back.
  return record;
}

// True while the scheduler is already working, so two runs never send the same post twice.
let running = false;

// The scheduler: send every scheduled post whose time has come. Called every 30 seconds by the server.
export async function runDuePosts(at = Date.now()) {
  // Already running: skip this turn.
  if (running) return 0;
  // Mark the scheduler as busy.
  running = true;
  try {
    // Posts that are scheduled and due.
    const due = load('social_publish', []).filter((x) => x.status === 'scheduled' && Date.parse(x.scheduledAt) <= at);
    // Send each one.
    for (const record of due) await sendNow(record);
    // How many were sent.
    return due.length;
  } finally {
    // Ready for the next run.
    running = false;
  }
}
