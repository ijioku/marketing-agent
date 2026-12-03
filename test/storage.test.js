// Tests for cloud storage of uploads (Cloudflare R2).
// A tiny pretend R2 server runs on this computer, so no real account or key is needed and nothing leaves the machine.
// Built-in Node test tools: test(), before() and after().
import { test, before, after } from 'node:test';
// assert: checks that results are what we expect.
import assert from 'node:assert/strict';
// fs: make and remove the throw-away folder.
import fs from 'node:fs';
// os: find the computer's temporary folder.
import os from 'node:os';
// path: join folder and file names.
import path from 'node:path';
// http: run the pretend R2 server.
import http from 'node:http';

// A fresh temporary data folder, set BEFORE the app code loads.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-test-'));
// Point the app's storage at the throw-away folder.
process.env.DATA_DIR = TMP;
// Make sure the database is off, so tests use local files.
delete process.env.DATABASE_URL;

// Load the app code after the settings above.
const { initStore, load } = await import('../lib/store.js');
// The upload code being tested.
const media = await import('../lib/media.js');

// Every request the pretend R2 server receives.
const requests = [];
// The answer code the pretend server gives (200 = OK; tests change it to fake a refusal).
let answerWith = 200;
// The pretend R2 server: it remembers each request and answers with `answerWith`.
const fake = http.createServer((req, res) => {
  // The file bytes sent with the request.
  const chunks = [];
  // Collect each piece of the body as it arrives.
  req.on('data', (c) => chunks.push(c));
  // When the whole request has arrived:
  req.on('end', () => {
    // remember what was asked,
    requests.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
    // and answer.
    res.writeHead(answerWith).end();
  });
});

// A fake JPEG photo (the right first bytes, padded to 64 bytes).
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60)]);
// Pretend settings, used only against the pretend server (they are not real keys).
const FAKE_KEY_ID = 'test-key-id';
// A pretend secret, to check it never shows up in a link.
const FAKE_SECRET = 'test-secret-not-real';

// Turn cloud storage on, pointing at the pretend server.
function useR2() {
  // A pretend account id.
  process.env.R2_ACCOUNT_ID = 'test-account';
  // The pretend key id.
  process.env.R2_ACCESS_KEY_ID = FAKE_KEY_ID;
  // The pretend secret.
  process.env.R2_SECRET_ACCESS_KEY = FAKE_SECRET;
  // A pretend bucket name.
  process.env.R2_BUCKET = 'test-bucket';
  // Send requests to the pretend server instead of Cloudflare.
  process.env.R2_ENDPOINT = `http://127.0.0.1:${fake.address().port}`;
}

// Turn cloud storage off again.
function noR2() {
  // Remove every R2 setting.
  for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_ENDPOINT']) delete process.env[k];
}

// Before the tests: open storage and start the pretend server on a free port.
before(async () => {
  // Open the data store.
  await initStore();
  // Start the pretend server (port 0 = any free port) and wait until it is listening.
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
});
// After the tests: stop the pretend server.
after(() => fake.close());
// After the tests: delete the throw-away folder.
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// Test: without the four R2 settings, files stay on this computer.
test('no R2 settings: files are kept in the local folder', async () => {
  // Make sure R2 is off.
  noR2();
  // The mode is "local".
  assert.equal(media.storageMode(), 'local');
  // Save a photo.
  const m = await media.saveMedia('mama-ks-kitchen', JPG, 'a.jpg');
  // Its record says "local",
  assert.equal(m.storage, 'local');
  // the file is in the uploads folder,
  assert.ok(fs.existsSync(path.join(TMP, 'uploads', `${m.id}.jpg`)));
  // and it gets no link (platforms can't reach this computer).
  assert.equal(await media.mediaLink(m), null);
});

// Test: with R2 settings, the file is sent to the bucket, signed, and not kept locally.
test('with R2 settings: the file is uploaded to the bucket with a signature', async () => {
  // Turn R2 on.
  useR2();
  // Forget earlier requests.
  requests.length = 0;
  // The mode is "r2".
  assert.equal(media.storageMode(), 'r2');
  // Save a photo.
  const m = await media.saveMedia('mama-ks-kitchen', JPG, 'jollof.jpg');
  // Exactly one request reached the pretend R2.
  assert.equal(requests.length, 1);
  // That request.
  const r = requests[0];
  // It was a PUT ("store this file"),
  assert.equal(r.method, 'PUT');
  // to bucket/uploads/<random id>.jpg,
  assert.equal(r.url, `/test-bucket/uploads/${m.id}.jpg`);
  // with the real file type,
  assert.equal(r.headers['content-type'], 'image/jpeg');
  // the exact file bytes,
  assert.deepEqual(r.body, JPG);
  // and a signature made with our key id (R2 refuses unsigned uploads).
  assert.match(r.headers.authorization, new RegExp(`^AWS4-HMAC-SHA256 Credential=${FAKE_KEY_ID}/\\d{8}/auto/s3/aws4_request`));
  // The secret itself is never sent.
  assert.ok(!JSON.stringify(r.headers).includes(FAKE_SECRET));
  // The record says "r2",
  assert.equal(m.storage, 'r2');
  // and no copy was written to the local folder.
  assert.ok(!fs.existsSync(path.join(TMP, 'uploads', `${m.id}.jpg`)));
});

// Test: if R2 refuses the upload, the owner gets a clear error and no broken record is saved.
test('an R2 refusal gives a clear error and saves no record', async () => {
  // Turn R2 on.
  useR2();
  // Make the pretend server refuse (403 = wrong key).
  answerWith = 403;
  // How many upload records there are now.
  const count = load('social_media', []).length;
  // The upload fails with a plain message and a 502 "storage failed" code.
  await assert.rejects(media.saveMedia('mama-ks-kitchen', JPG, 'x.jpg'), (err) => err.status === 502 && /cloud storage/.test(err.message));
  // No new record was saved.
  assert.equal(load('social_media', []).length, count);
  // Back to normal answers.
  answerWith = 200;
});

// Test: if R2 can't be reached at all, the owner also gets the clear error.
test('an unreachable R2 gives the same clear error', async () => {
  // Turn R2 on,
  useR2();
  // but point it at a port where nothing is listening.
  process.env.R2_ENDPOINT = 'http://127.0.0.1:1';
  // The upload fails with the 502 "storage failed" error.
  await assert.rejects(media.saveMedia('mama-ks-kitchen', JPG, 'x.jpg'), (err) => err.status === 502);
});

// Test: the private link for platforms is signed, short-lived and holds no secret.
test('mediaLink gives a signed link that expires', async () => {
  // Turn R2 on.
  useR2();
  // Save a photo to the pretend R2.
  const m = await media.saveMedia('mama-ks-kitchen', JPG, 'link.jpg');
  // Ask for a link.
  const link = new URL(await media.mediaLink(m));
  // It points at that one file,
  assert.equal(link.pathname, `/test-bucket/uploads/${m.id}.jpg`);
  // lasts 1 hour by default,
  assert.equal(link.searchParams.get('X-Amz-Expires'), '3600');
  // carries a signature,
  assert.match(link.searchParams.get('X-Amz-Signature'), /^[a-f0-9]{64}$/);
  // and never contains the secret.
  assert.ok(!link.href.includes(FAKE_SECRET));
  // A too-short time is raised to the 1-minute minimum.
  assert.equal(new URL(await media.mediaLink(m, 5)).searchParams.get('X-Amz-Expires'), '60');
  // A too-long time is cut to R2's 7-day maximum.
  assert.equal(new URL(await media.mediaLink(m, 9e9)).searchParams.get('X-Amz-Expires'), '604800');
});

// Test: deleting a business's uploads also deletes its files in R2.
test('deleteMediaFor deletes the files from R2 too', async () => {
  // Turn R2 on.
  useR2();
  // Upload one file for the gym.
  const m = await media.saveMedia('fitzone-gym-vi', JPG, 'gym.jpg');
  // Forget earlier requests.
  requests.length = 0;
  // Delete the gym's uploads.
  await media.deleteMediaFor('fitzone-gym-vi');
  // A DELETE for that file reached the pretend R2.
  assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [`DELETE /test-bucket/uploads/${m.id}.jpg`]);
  // Its record is gone.
  assert.equal(media.getMedia(m.id), null);
});
