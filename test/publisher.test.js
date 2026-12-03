// Tests for the Orikella Social "New post" screen: uploads, platform rules, sending and scheduling.
// They use a throw-away data folder and no AI key, so nothing real is touched or posted.
// Built-in Node test tools: test() and assert.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
// fs/os/path: make and remove the throw-away folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A fresh temporary data folder, set BEFORE the app code loads.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'publisher-test-'));
process.env.DATA_DIR = TMP;
delete process.env.AI_API_KEY;
delete process.env.DATABASE_URL;

// Load the app code after the settings above.
const { initStore } = await import('../lib/store.js');
const media = await import('../lib/media.js');
const pub = await import('../lib/publisher.js');
const { writeCaption } = await import('../lib/ai.js');
const { getBusiness } = await import('../lib/businesses.js');

// Two sample businesses that ship with the app.
const BIZ = 'mama-ks-kitchen';
const OTHER = 'fitzone-gym-vi';

// Tiny fake files with the right first bytes (padded to 64 bytes).
const pad = (head) => Buffer.concat([head, Buffer.alloc(64 - head.length)]);
const JPG = pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
const PNG = pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const MP4 = pad(Buffer.from('\0\0\0\x18ftypisom', 'latin1'));
const MOV = pad(Buffer.from('\0\0\0\x14ftypqt  ', 'latin1'));
const HEIC = pad(Buffer.from('\0\0\0\x18ftypheic', 'latin1'));

// Open storage before the tests; delete the folder after.
before(async () => { await initStore(); });
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('file types are read from the bytes, not the name', () => {
  assert.equal(media.sniffType(JPG).mime, 'image/jpeg');
  assert.equal(media.sniffType(PNG).mime, 'image/png');
  assert.equal(media.sniffType(MP4).kind, 'video');
  assert.equal(media.sniffType(MOV).mime, 'video/quicktime');
  // HEIC photos, PDFs and scripts are refused.
  assert.equal(media.sniffType(HEIC), null);
  assert.equal(media.sniffType(pad(Buffer.from('%PDF-1.7'))), null);
  assert.equal(media.sniffType(pad(Buffer.from('<script>alert(1)</script>'))), null);
});

test('uploads are saved under random names with size limits', () => {
  // A photo saves, with a cleaned display name and a random file name.
  const m = media.saveMedia(BIZ, JPG, '../../evil<b>.jpg');
  assert.equal(m.kind, 'image');
  assert.equal(m.name, '....evilb.jpg');
  assert.ok(fs.existsSync(path.join(TMP, 'uploads', `${m.id}.jpg`)));
  // A fake "photo" that is really text is refused.
  assert.throws(() => media.saveMedia(BIZ, pad(Buffer.from('hello')), 'x.jpg'), /Only JPG/);
  // A photo over 8 MB is refused.
  const big = Buffer.concat([JPG, Buffer.alloc(media.MAX_IMAGE_BYTES)]);
  assert.throws(() => media.saveMedia(BIZ, big, 'big.jpg'), /too big/);
});

test('platform rules are checked', () => {
  const photo = { kind: 'image' };
  const video = { kind: 'video' };
  // Facebook can post text only.
  assert.deepEqual(pub.checkPost({ caption: 'Hi', media: null, platforms: ['facebook'] }), []);
  // Instagram needs media; TikTok and YouTube need a video.
  assert.match(pub.checkPost({ caption: 'Hi', media: null, platforms: ['instagram'] })[0], /Instagram needs/);
  assert.match(pub.checkPost({ caption: 'Hi', media: photo, platforms: ['tiktok'] })[0], /only accepts videos/);
  assert.deepEqual(pub.checkPost({ caption: 'Hi', media: video, platforms: ['tiktok', 'youtube', 'instagram', 'facebook'] }), []);
  // Instagram's 2,200 character limit and YouTube's 100 character title.
  assert.match(pub.checkPost({ caption: 'x'.repeat(2201), media: photo, platforms: ['instagram'] })[0], /too long for Instagram/);
  assert.match(pub.checkPost({ caption: 'y'.repeat(101), media: video, platforms: ['youtube'] })[0], /first line/);
});

test('Send now goes to every ticked platform (test mode, nothing posted)', async () => {
  // Upload a video, then send it to all four platforms.
  const v = media.saveMedia(BIZ, MP4, 'jollof.mp4');
  const r = await pub.createPublish(BIZ, { caption: 'Fresh jollof today!', mediaId: v.id, platforms: ['facebook', 'instagram', 'tiktok', 'youtube', 'myspace'] });
  // Unknown platforms are dropped; the four real ones each get a test result.
  assert.deepEqual(r.platforms, ['facebook', 'instagram', 'tiktok', 'youtube']);
  assert.equal(r.status, 'done');
  for (const k of r.platforms) assert.equal(r.results[k].status, 'test');
  // It shows in the list.
  assert.equal(pub.listPublish(BIZ)[0].id, r.id);
});

test('bad posts are refused with clear reasons', async () => {
  // Nothing ticked.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', platforms: [] }), /Tick at least one/);
  // Nothing to post.
  await assert.rejects(pub.createPublish(BIZ, { caption: '  ', platforms: ['facebook'] }), /Write a caption/);
  // A photo sent to TikTok.
  const p = media.saveMedia(BIZ, PNG, 'menu.png');
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Menu', mediaId: p.id, platforms: ['tiktok'] }), /only accepts videos/);
  // Another business's upload can't be used.
  const theirs = media.saveMedia(OTHER, JPG, 'gym.jpg');
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', mediaId: theirs.id, platforms: ['facebook'] }), /not found/);
  // A time in the past, or too far ahead.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', platforms: ['facebook'], scheduledAt: '2020-01-01T10:00:00Z' }), /at least one minute/);
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Hi', platforms: ['facebook'], scheduledAt: new Date(Date.now() + 90 * 86_400_000).toISOString() }), /60 days/);
});

test('scheduled posts wait, go out when due, and can be cancelled', async () => {
  // Schedule two posts for 10 minutes from now.
  const at = new Date(Date.now() + 10 * 60_000).toISOString();
  const a = await pub.createPublish(BIZ, { caption: 'Lunch special', platforms: ['facebook'], scheduledAt: at });
  const b = await pub.createPublish(BIZ, { caption: 'Dinner special', platforms: ['facebook'], scheduledAt: at });
  assert.equal(a.status, 'scheduled');
  assert.deepEqual(a.results, {});
  // Cancel the second one.
  assert.equal(pub.cancelPublish(b.id).status, 'cancelled');
  assert.throws(() => pub.cancelPublish(b.id), /Only scheduled/);
  // Not due yet: the scheduler sends nothing.
  assert.equal(await pub.runDuePosts(Date.now()), 0);
  // 11 minutes later: the first one goes out, the cancelled one doesn't.
  assert.equal(await pub.runDuePosts(Date.now() + 11 * 60_000), 1);
  assert.equal(pub.getPublish(a.id).status, 'done');
  assert.equal(pub.getPublish(a.id).results.facebook.status, 'test');
  assert.equal(pub.getPublish(b.id).status, 'cancelled');
});

test('AI caption falls back to a profile-only caption when AI is off', async () => {
  const r = await writeCaption(getBusiness(BIZ), 'our new jollof platter');
  assert.equal(r.mode, 'offline');
  assert.match(r.caption, /jollof platter/);
  assert.ok(r.hashtags.length >= 1);
});

test('demo cleanup deletes a business\'s uploads', () => {
  // The other business has one upload saved above.
  const before = fs.readdirSync(path.join(TMP, 'uploads')).length;
  media.deleteMediaFor(OTHER);
  assert.equal(fs.readdirSync(path.join(TMP, 'uploads')).length, before - 1);
});
