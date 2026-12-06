// Tests for real Facebook + Instagram posting (Orikella Social, step 5).
// A pretend Meta server and a pretend R2 run on this computer: no real account, token or post is involved.
// Built-in Node test tools.
import { test, before, after } from 'node:test';
// assert: checks that results are what we expect.
import assert from 'node:assert/strict';
// fs: make and remove the throw-away folder.
import fs from 'node:fs';
// os: find the computer's temporary folder.
import os from 'node:os';
// path: join folder and file names.
import path from 'node:path';
// http: run the pretend servers.
import http from 'node:http';

// A fresh temporary data folder, set BEFORE the app code loads.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-test-'));
// Point the app's storage at the throw-away folder.
process.env.DATA_DIR = TMP;
// Make sure the database is off, so tests use local files.
delete process.env.DATABASE_URL;
// Check for "video ready?" every 5 ms instead of every 5 seconds, so tests are quick.
process.env.META_POLL_MS = '5';

// Load the app code after the settings above.
const { initStore } = await import('../lib/store.js');
// Uploads.
const media = await import('../lib/media.js');
// Sending.
const pub = await import('../lib/publisher.js');
// Which platforms are live.
const { isLive } = await import('../lib/meta-publish.js');
// The public demo business.
const { DEMO_ID } = await import('../lib/demo.js');

// The business connected for real in these tests.
const BIZ = 'kobain-kulture';
// A pretend secret token, to check it never appears in an address.
const TOKEN = 'pretend-page-token';

// Every request the pretend Meta receives.
const calls = [];
// Answers the pretend Instagram gives to "is it ready?" checks, one per check (then FINISHED).
let igStatuses = [];
// When set, the pretend Meta refuses requests whose path contains this text.
let refusePath = '';
// The pretend Meta server.
const meta = http.createServer((req, res) => {
  // Collect the request body.
  let body = '';
  // Add each piece as it arrives.
  req.on('data', (c) => (body += c));
  // When it's all here:
  req.on('end', () => {
    // The address without the query part, and the query/body fields.
    const url = new URL(req.url, 'http://x');
    // The fields that were sent (form body for POST, query for GET).
    const fields = Object.fromEntries(new URLSearchParams(req.method === 'POST' ? body : url.search));
    // Remember the call.
    calls.push({ method: req.method, path: url.pathname, query: url.search, fields, auth: req.headers.authorization || '' });
    // A small helper to answer with JSON.
    const send = (code, obj) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
    // Refuse on purpose when a test asks for it.
    if (refusePath && url.pathname.includes(refusePath)) return send(400, { error: { message: 'Pretend refusal' } });
    // Facebook text post.
    if (url.pathname === '/PAGE1/feed') return send(200, { id: 'PAGE1_111' });
    // Facebook photo post.
    if (url.pathname === '/PAGE1/photos') return send(200, { id: '222', post_id: 'PAGE1_222' });
    // Facebook video post.
    if (url.pathname === '/PAGE1/videos') return send(200, { id: '333' });
    // Instagram: make a container.
    if (url.pathname === '/IG1/media') return send(200, { id: 'BOX1' });
    // Instagram: "is it ready?" (the next planned answer, then FINISHED).
    if (url.pathname === '/BOX1') return send(200, { status_code: igStatuses.shift() || 'FINISHED' });
    // Instagram: publish.
    if (url.pathname === '/IG1/media_publish') return send(200, { id: 'IGPOST1' });
    // Instagram: the post's public link.
    if (url.pathname === '/IGPOST1') return send(200, { permalink: 'https://www.instagram.com/p/abc/' });
    // Anything else: not found.
    send(404, { error: { message: 'Unknown path' } });
  });
});
// The pretend R2 server: accepts every upload.
const r2 = http.createServer((req, res) => { req.resume(); req.on('end', () => res.writeHead(200).end()); });

// Fake file contents with the right first bytes.
const pad = (head) => Buffer.concat([head, Buffer.alloc(64 - head.length)]);
// A fake JPEG photo.
const JPG = pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
// A fake PNG photo.
const PNG = pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
// A fake MP4 video.
const MP4 = pad(Buffer.from('\0\0\0\x18ftypisom', 'latin1'));

// Turn on the pretend R2 cloud storage.
function useR2() {
  // Pretend account, keys and bucket.
  Object.assign(process.env, { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_BUCKET: 'b' });
  // Send uploads to the pretend R2.
  process.env.R2_ENDPOINT = `http://127.0.0.1:${r2.address().port}`;
}
// Connect the pretend Facebook Page and Instagram account to BIZ.
function connectMeta() {
  // The business, Page, token and Instagram account.
  Object.assign(process.env, { SOCIAL_LIVE_BUSINESS: BIZ, FACEBOOK_PAGE_ID: 'PAGE1', FACEBOOK_PAGE_TOKEN: TOKEN, INSTAGRAM_BUSINESS_ID: 'IG1' });
  // Send Meta requests to the pretend Meta.
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${meta.address().port}`;
}
// Disconnect Meta again.
function disconnectMeta() {
  // Remove every Meta posting setting.
  for (const k of ['SOCIAL_LIVE_BUSINESS', 'FACEBOOK_PAGE_ID', 'FACEBOOK_PAGE_TOKEN', 'INSTAGRAM_BUSINESS_ID', 'META_GRAPH_BASE']) delete process.env[k];
}

// Before the tests: open storage and start both pretend servers.
before(async () => {
  // Open the data store.
  await initStore();
  // Start the pretend Meta on a free port.
  await new Promise((ok) => meta.listen(0, '127.0.0.1', ok));
  // Start the pretend R2 on a free port.
  await new Promise((ok) => r2.listen(0, '127.0.0.1', ok));
});
// After the tests: stop the pretend Meta.
after(() => meta.close());
// After the tests: stop the pretend R2.
after(() => r2.close());
// After the tests: delete the throw-away folder.
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// Test: without settings, nothing is live and posts stay in test mode.
test('without Meta settings, posts stay in test mode', async () => {
  // Make sure Meta is off.
  disconnectMeta();
  // Facebook isn't live.
  assert.equal(isLive('facebook', BIZ), false);
  // Forget earlier calls.
  calls.length = 0;
  // Send a text post to Facebook.
  const r = await pub.createPublish(BIZ, { caption: 'Hello', platforms: ['facebook'] });
  // It's a test result,
  assert.equal(r.results.facebook.status, 'test');
  // and Meta was never contacted.
  assert.equal(calls.length, 0);
});

// Test: only the connected business posts for real; others and the demo stay in test mode.
test('only the connected business is live, never the demo', () => {
  // Connect Meta.
  connectMeta();
  // The connected business is live on Facebook and Instagram.
  assert.equal(isLive('facebook', BIZ) && isLive('instagram', BIZ), true);
  // Another business isn't.
  assert.equal(isLive('facebook', 'mama-ks-kitchen'), false);
  // TikTok isn't connected yet.
  assert.equal(isLive('tiktok', BIZ), false);
  // Even if someone sets the demo hotel as the live business, it stays in test mode.
  process.env.SOCIAL_LIVE_BUSINESS = DEMO_ID;
  // The demo is never live.
  assert.equal(isLive('facebook', DEMO_ID), false);
  // Put the real setting back.
  process.env.SOCIAL_LIVE_BUSINESS = BIZ;
});

// Test: a text post goes to the Page's feed, with the token in the body, not the address.
test('a text post is posted to the Facebook Page', async () => {
  // Connect Meta.
  connectMeta();
  // Forget earlier calls.
  calls.length = 0;
  // Send a text post to Facebook.
  const r = await pub.createPublish(BIZ, { caption: 'New drop Friday!', platforms: ['facebook'] });
  // It was posted,
  assert.equal(r.results.facebook.status, 'posted');
  // with a link to the post.
  assert.equal(r.results.facebook.url, 'https://www.facebook.com/PAGE1_111');
  // One call to the Page's feed,
  assert.equal(calls[0].path, '/PAGE1/feed');
  // with the caption,
  assert.equal(calls[0].fields.message, 'New drop Friday!');
  // the token in the body,
  assert.equal(calls[0].fields.access_token, TOKEN);
  // and the token NOT in the address.
  assert.ok(!calls[0].query.includes(TOKEN));
});

// Test: a JPG photo goes to Facebook and Instagram using a signed R2 link.
test('a photo is posted to Facebook and Instagram from a signed R2 link', async () => {
  // Cloud storage and Meta on.
  useR2(); connectMeta();
  // Upload a photo to the pretend R2.
  const m = await media.saveMedia(BIZ, JPG, 'shirt.jpg');
  // Forget earlier calls.
  calls.length = 0;
  // Send it to both.
  const r = await pub.createPublish(BIZ, { caption: 'Fresh shirts', mediaId: m.id, platforms: ['facebook', 'instagram'] });
  // Both posted.
  assert.equal(r.status, 'done');
  // Facebook links to the photo post.
  assert.equal(r.results.facebook.url, 'https://www.facebook.com/PAGE1_222');
  // Instagram links to its public post.
  assert.equal(r.results.instagram.url, 'https://www.instagram.com/p/abc/');
  // Facebook got the photo as a signed link to that file.
  const fb = calls.find((c) => c.path === '/PAGE1/photos');
  // The link points at the file and is signed.
  assert.match(fb.fields.url, new RegExp(`/b/uploads/${m.id}\\.jpg\\?.*X-Amz-Signature=`));
  // Instagram: container made with the same kind of link,
  assert.match(calls.find((c) => c.path === '/IG1/media').fields.image_url, /X-Amz-Signature=/);
  // then published.
  assert.equal(calls.find((c) => c.path === '/IG1/media_publish').fields.creation_id, 'BOX1');
  // The "is it ready?" check sent the token in a header, not the address.
  const check = calls.find((c) => c.path === '/BOX1');
  // Token in the header,
  assert.equal(check.auth, `Bearer ${TOKEN}`);
  // not in the address.
  assert.ok(!check.query.includes(TOKEN));
});

// Test: Instagram videos go up as Reels, and the app waits until Meta has processed them.
test('a video waits for Instagram to finish processing, then posts as a Reel', async () => {
  // Cloud storage and Meta on.
  useR2(); connectMeta();
  // Instagram says "still working" twice, then finished.
  igStatuses = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED'];
  // Upload a video.
  const v = await media.saveMedia(BIZ, MP4, 'drop.mp4');
  // Forget earlier calls.
  calls.length = 0;
  // Send it to Instagram.
  const r = await pub.createPublish(BIZ, { caption: 'Drop day', mediaId: v.id, platforms: ['instagram'] });
  // It was posted,
  assert.equal(r.results.instagram.status, 'posted');
  // as a Reel,
  assert.equal(calls.find((c) => c.path === '/IG1/media').fields.media_type, 'REELS');
  // after checking three times.
  assert.equal(calls.filter((c) => c.path === '/BOX1').length, 3);
});

// Test: if Meta refuses one platform, the other still posts and the reason is shown.
test('a Meta refusal on one platform doesn\'t stop the other', async () => {
  // Cloud storage and Meta on.
  useR2(); connectMeta();
  // Upload a photo.
  const m = await media.saveMedia(BIZ, JPG, 'x.jpg');
  // Make Instagram refuse.
  refusePath = '/IG1/';
  // Send to both.
  const r = await pub.createPublish(BIZ, { caption: 'Hi', mediaId: m.id, platforms: ['facebook', 'instagram'] });
  // Back to normal.
  refusePath = '';
  // Partly sent:
  assert.equal(r.status, 'partly');
  // Facebook posted,
  assert.equal(r.results.facebook.status, 'posted');
  // Instagram failed with Meta's own reason.
  assert.match(r.results.instagram.note, /Meta said: Pretend refusal/);
});

// Test: Instagram's photo-type rule and the need for cloud storage.
test('PNG photos are refused for Instagram, and local files explain that R2 is needed', async () => {
  // Meta on.
  connectMeta();
  // Cloud storage on, for the PNG upload.
  useR2();
  // Upload a PNG.
  const p = await media.saveMedia(BIZ, PNG, 'logo.png');
  // Instagram refuses PNGs before anything is sent.
  await assert.rejects(pub.createPublish(BIZ, { caption: 'Logo', mediaId: p.id, platforms: ['instagram'] }), /only accepts JPG/);
  // Turn cloud storage off and upload a JPG locally.
  for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_ENDPOINT']) delete process.env[k];
  // This photo is kept on this computer only.
  const local = await media.saveMedia(BIZ, JPG, 'local.jpg');
  // Send it to Facebook.
  const r = await pub.createPublish(BIZ, { caption: 'Hi', mediaId: local.id, platforms: ['facebook'] });
  // It fails with a clear reason: Meta can't reach a file on this computer.
  assert.match(r.results.facebook.note, /cloud storage/);
});
