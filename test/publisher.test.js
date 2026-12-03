// Tests for the Orikella Social "New post" screen: uploads, platform rules, sending and scheduling.
// They use a throw-away data folder and no AI key, so nothing real is touched or posted.
// Built-in Node test tools: test() and assert.
import { test, before, after } from 'node:test';
// assert: checks that results are what we expect.
import assert from 'node:assert/strict';
// fs/os/path: make and remove the throw-away folder.
import fs from 'node:fs';
// os: find the computer's temporary folder.
import os from 'node:os';
// path: join folder and file names.
import path from 'node:path';

// A fresh temporary data folder, set BEFORE the app code loads.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'publisher-test-'));
// Point the app's storage at the throw-away folder.
process.env.DATA_DIR = TMP;
// Make sure the AI is off, so tests use the offline writer.
delete process.env.AI_API_KEY;
// Make sure the database is off, so tests use local files.
delete process.env.DATABASE_URL;

// Load the app code after the settings above.
const { initStore } = await import('../lib/store.js');
// Uploads.
const media = await import('../lib/media.js');
// Sending, scheduling and platform rules.
const pub = await import('../lib/publisher.js');
// The AI caption writer.
const { writeCaption } = await import('../lib/ai.js');
// Read business profiles.
const { getBusiness } = await import('../lib/businesses.js');

// Two sample businesses that ship with the app.
const BIZ = 'mama-ks-kitchen';
// A second business, to check one can't use the other's files.
const OTHER = 'fitzone-gym-vi';

// Tiny fake files with the right first bytes (padded to 64 bytes).
const pad = (head) => Buffer.concat([head, Buffer.alloc(64 - head.length)]);
// A fake JPEG photo.
const JPG = pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
// A fake PNG photo.
const PNG = pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
// A fake MP4 video.
const MP4 = pad(Buffer.from('\0\0\0\x18ftypisom', 'latin1'));
// A fake iPhone MOV video.
const MOV = pad(Buffer.from('\0\0\0\x14ftypqt  ', 'latin1'));
// A fake HEIC photo (which we refuse).
const HEIC = pad(Buffer.from('\0\0\0\x18ftypheic', 'latin1'));

// Open storage before the tests; delete the folder after.
before(async () => { await initStore(); });
// Delete the throw-away folder after the tests.
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// Test: the real file type is read from the first bytes.
test('file types are read from the bytes, not the name', () => {
  // JPEG recognised.
  assert.equal(media.sniffType(JPG).mime, 'image/jpeg');
  // PNG recognised.
  assert.equal(media.sniffType(PNG).mime, 'image/png');
  // MP4 recognised as a video.
  assert.equal(media.sniffType(MP4).kind, 'video');
  // MOV recognised.
  assert.equal(media.sniffType(MOV).mime, 'video/quicktime');
  // HEIC photos, PDFs and scripts are refused.
  assert.equal(media.sniffType(HEIC), null);
  // A PDF is refused.
  assert.equal(media.sniffType(pad(Buffer.from('%PDF-1.7'))), null);
  // A script is refused.
  assert.equal(media.sniffType(pad(Buffer.from('<script>alert(1)</script>'))), null);
});

// Test: uploads get random names and size limits.
test('uploads are saved under random names with size limits', async () => {
  // A photo saves, with a cleaned display name and a random file name.
  const m = await media.saveMedia(BIZ, JPG, '../../evil<b>.jpg');
  // It is recognised as a photo,
  assert.equal(m.kind, 'image');
  // its display name has the dangerous characters removed,
  assert.equal(m.name, '....evilb.jpg');
  // and the file is saved under its random id.
  assert.ok(fs.existsSync(path.join(TMP, 'uploads', `${m.id}.jpg`)));
  // A fake "photo" that is really text is refused.
  await assert.rejects(media.saveMedia(BIZ, pad(Buffer.from('hello')), 'x.jpg'), /Only JPG/);
  // A photo over 8 MB is refused.
  const big = Buffer.concat([JPG, Buffer.alloc(media.MAX_IMAGE_BYTES)]);
  // Refused as too big.
  await assert.rejects(media.saveMedia(BIZ, big, 'big.jpg'), /too big/);
});

// Test: each platform's rules are checked.
test('platform rules are checked', () => {
  // A pretend photo.
  const photo = { kind: 'image' };
  // A pretend video.
  const video = { kind: 'video' };
  // Facebook can post text only.
  assert.deepEqual(pub.checkPost({ caption: 'Hi', media: null, platforms: ['facebook'] }), []);
  // Instagram needs media; TikTok and YouTube need a video.
  assert.match(pub.checkPost({ caption: 'Hi', media: null, platforms: ['instagram'] })[0], /Instagram needs/);
  // A photo to TikTok is refused.
  assert.match(pub.checkPost({ caption: 'Hi', media: photo, platforms: ['tiktok'] })[0], /only accepts videos/);
  // A video can go to all four platforms.
  assert.deepEqual(pub.checkPost({ caption: 'Hi', media: video, platforms: ['tiktok', 'youtube', 'instagram', 'facebook'] }), []);
  // Instagram's 2,200 character limit and YouTube's 100 character title.
  assert.match(pub.checkPost({ caption: 'x'.repeat(2201), media: photo, platforms: ['instagram'] })[0], /too long for Instagram/);
  // A YouTube title (first line) over 100 characters is refused.
  assert.match(pub.checkPost({ caption: 'y'.repeat(101), media: video, platforms: ['youtube'] })[0], /first line/);
});

// Test: Send now gives every ticked platform a test result.
test('Send now goes to every ticked platform (test mode, nothing posted)', async () => {
  // Upload a video, then send it to all four platforms.
  const v = await media.saveMedia(BIZ, MP4, 'jollof.mp4');
  // Includes a made-up platform "myspace", which should be dropped.
  const r = await pub.createPublish(BIZ, { caption: 'Fresh jollof today!', mediaId: v.id, platforms: ['facebook', 'instagram', 'tiktok', 'youtube', 'myspace'] });
  // Unknown platforms are dropped; the four real ones each get a test result.
  assert.deepEqual(r.platforms, ['facebook', 'instagram', 'tiktok', 'youtube']);
  // The post is done.
  assert.equal(r.status, 'done');
  // Every platform shows "test" (nothing was really posted).
  for (const k of r.platforms) assert.equal(r.results[k].status, 'test');
  // It shows in the list.
  assert.equal(pub.listPublish(BIZ)[0].id, r.id);
});

// Test: bad posts are refused with clear reasons.
test('bad posts are refused with clear reasons', async () => {
  // Nothing ticked.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', platforms: [] }), /Tick at least one/);
  // Nothing to post.
  await assert.rejects(pub.createPublish(BIZ, { caption: '  ', platforms: ['facebook'] }), /Write a caption/);
  // A photo sent to TikTok.
  const p = await media.saveMedia(BIZ, PNG, 'menu.png');
  // TikTok refuses a photo.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Menu', mediaId: p.id, platforms: ['tiktok'] }), /only accepts videos/);
  // Another business's upload can't be used.
  const theirs = await media.saveMedia(OTHER, JPG, 'gym.jpg');
  // The other business's photo is refused.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', mediaId: theirs.id, platforms: ['facebook'] }), /not found/);
  // A time in the past, or too far ahead.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', platforms: ['facebook'], scheduledAt: '2020-01-01T10:00:00Z' }), /at least one minute/);
  // 90 days ahead is refused (max 60).
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', platforms: ['facebook'], scheduledAt: new Date(Date.now() + 90 * 86_400_000).toISOString() }), /60 days/);
});

// Test: scheduling, the scheduler and cancelling.
test('scheduled posts wait, go out when due, and can be cancelled', async () => {
  // Schedule two posts for 10 minutes from now.
  const at = new Date(Date.now() + 10 * 60_000).toISOString();
  // First scheduled post.
  const a = await pub.createPublish(BIZ, { caption: 'Lunch special', platforms: ['facebook'], scheduledAt: at });
  // Second scheduled post.
  const b = await pub.createPublish(BIZ, { caption: 'Dinner special', platforms: ['facebook'], scheduledAt: at });
  // It waits as scheduled,
  assert.equal(a.status, 'scheduled');
  // with no results yet.
  assert.deepEqual(a.results, {});
  // Cancel the second one.
  assert.equal(pub.cancelPublish(b.id).status, 'cancelled');
  // Cancelling it twice is refused.
  assert.throws(() => pub.cancelPublish(b.id), /Only scheduled/);
  // Not due yet: the scheduler sends nothing.
  assert.equal(await pub.runDuePosts(Date.now()), 0);
  // 11 minutes later: the first one goes out, the cancelled one doesn't.
  assert.equal(await pub.runDuePosts(Date.now() + 11 * 60_000), 1);
  // The first one is now done,
  assert.equal(pub.getPublish(a.id).status, 'done');
  // with a test result for Facebook,
  assert.equal(pub.getPublish(a.id).results.facebook.status, 'test');
  // and the cancelled one stayed cancelled.
  assert.equal(pub.getPublish(b.id).status, 'cancelled');
});

// Test: with AI off, captions still work.
test('AI caption falls back to a profile-only caption when AI is off', async () => {
  // Ask for a caption about a jollof platter.
  const r = await writeCaption(getBusiness(BIZ), 'our new jollof platter');
  // It used the offline writer,
  assert.equal(r.mode, 'offline');
  // included the owner's idea,
  assert.match(r.caption, /jollof platter/);
  // and added hashtags.
  assert.ok(r.hashtags.length >= 1);
});

// Test: the demo cleanup removes a business's files.
test('demo cleanup deletes a business\'s uploads', async () => {
  // The other business has one upload saved above.
  const before = fs.readdirSync(path.join(TMP, 'uploads')).length;
  // Delete that business's uploads.
  await media.deleteMediaFor(OTHER);
  // One fewer file in the folder.
  assert.equal(fs.readdirSync(path.join(TMP, 'uploads')).length, before - 1);
});
