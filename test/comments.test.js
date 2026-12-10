// Tests for Orikella Social comment replies, keyword → DM rules and Messenger DMs.
// A pretend Meta server runs on this computer: no real account, token, comment or DM is involved.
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
// http: run the pretend Meta server.
import http from 'node:http';

// A fresh temporary data folder, set BEFORE the app code loads.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'comments-test-'));
// Point the app's storage at the throw-away folder.
process.env.DATA_DIR = TMP;
// Make sure the AI and database are off.
delete process.env.AI_API_KEY;
// No database: use local files.
delete process.env.DATABASE_URL;

// Load the app code after the settings above.
const { initStore } = await import('../lib/store.js');
// The comment code being tested.
const cm = await import('../lib/comments.js');
// The DM code (for Messenger).
const { extractMessages } = await import('../lib/social.js');
// Read business profiles.
const { getBusiness } = await import('../lib/businesses.js');

// The business used in the tests.
const BIZ = 'kobain-kulture';
// Every request the pretend Meta receives.
const calls = [];
// The pretend Meta: remembers each request and answers with a made-up id.
const meta = http.createServer((req, res) => {
  // Collect the body.
  let body = '';
  // Add each piece as it arrives.
  req.on('data', (c) => (body += c));
  // When it's all here, remember it and answer.
  req.on('end', () => { calls.push({ path: new URL(req.url, 'http://x').pathname, fields: Object.fromEntries(new URLSearchParams(body)) }); res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"id":"R1","message_id":"M1"}'); });
});

// Connect the pretend Facebook Page and Instagram account to BIZ.
function connectMeta() {
  // The business, Page, token and Instagram account.
  Object.assign(process.env, { SOCIAL_LIVE_BUSINESS: BIZ, FACEBOOK_PAGE_ID: 'PAGE1', FACEBOOK_PAGE_TOKEN: 'pretend-token', INSTAGRAM_BUSINESS_ID: 'IG1' });
  // Send Meta requests to the pretend Meta.
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${meta.address().port}`;
}
// Disconnect Meta again.
function disconnectMeta() {
  // Remove every Meta setting.
  for (const k of ['SOCIAL_LIVE_BUSINESS', 'FACEBOOK_PAGE_ID', 'FACEBOOK_PAGE_TOKEN', 'INSTAGRAM_BUSINESS_ID', 'META_GRAPH_BASE']) delete process.env[k];
}

// Before the tests: open storage and start the pretend Meta.
before(async () => {
  // Open the data store.
  await initStore();
  // Start the pretend Meta on a free port.
  await new Promise((ok) => meta.listen(0, '127.0.0.1', ok));
});
// After the tests: stop the pretend Meta.
after(() => meta.close());
// After the tests: delete the throw-away folder.
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// Test: Meta's webhook payloads become simple comments; our own replies are ignored.
test('new comments are read from Facebook and Instagram webhooks', () => {
  // Connect, so the Page and Instagram account map to BIZ.
  connectMeta();
  // A Facebook comment from someone, and our own reply (from the Page itself).
  const fb = { object: 'page', entry: [{ id: 'PAGE1', changes: [
    // Someone else's comment.
    { field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C1', post_id: 'P1', from: { id: 'U1', name: 'Ada Obi' }, message: 'Price?' } },
    // Our own reply.
    { field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C2', post_id: 'P1', from: { id: 'PAGE1', name: 'Kobain' }, message: 'Thanks!' } },
  ] }] };
  // Only the follower's comment is kept.
  const got = cm.extractComments(fb);
  // One comment.
  assert.equal(got.length, 1);
  // Its details.
  assert.deepEqual([got[0].platform, got[0].commentId, got[0].name, got[0].text], ['facebook', 'C1', 'Ada Obi', 'Price?']);
  // An Instagram comment.
  const ig = { object: 'instagram', entry: [{ id: 'IG1', changes: [{ field: 'comments', value: { id: 'IC1', text: 'PRICE', from: { id: 'U2', username: 'tolu.x' }, media: { id: 'MED1' } } }] }] };
  // It's read with the username as the name.
  assert.equal(cm.extractComments(ig)[0].name, 'tolu.x');
  // The accounts map to BIZ; unknown ones don't.
  assert.equal(cm.businessForAccount('instagram', 'IG1'), BIZ);
  // Unknown account: no business.
  assert.equal(cm.businessForAccount('facebook', 'SOMEONE-ELSE'), '');
});

// Test: keyword rules are checked and match whole words in any capitals.
test('keyword rules are validated and match whole words', () => {
  // A bad keyword (two words) is refused.
  assert.throws(() => cm.addRule(BIZ, { keyword: 'how much', replies: ['x'], dm: 'y' }), /one word/);
  // A rule without a DM is refused.
  assert.throws(() => cm.addRule(BIZ, { keyword: 'PRICE', replies: ['x'], dm: '' }), /private message/);
  // A good rule saves, with the keyword in capitals and blank reply lines dropped.
  const r = cm.addRule(BIZ, { keyword: 'price', replies: ['check your DMs 📩', '', 'sent you the prices!'], dm: 'Shirts are ₦15,000.' });
  // Capitals.
  assert.equal(r.keyword, 'PRICE');
  // Two replies kept.
  assert.equal(r.replies.length, 2);
  // The same keyword twice is refused.
  assert.throws(() => cm.addRule(BIZ, { keyword: 'Price', replies: ['x'], dm: 'y' }), /already/);
  // "price?" matches.
  assert.equal(cm.matchRule(BIZ, 'price?')?.keyword, 'PRICE');
  // "priceless" doesn't.
  assert.equal(cm.matchRule(BIZ, 'this is priceless'), null);
});

// Test: in test mode, a keyword comment gets a public reply and a DM, recorded but not sent.
test('a keyword comment gets a reply and a DM (test mode: nothing sent)', async () => {
  // Not connected.
  disconnectMeta();
  // Forget earlier calls.
  calls.length = 0;
  // A follower comments PRICE.
  const c = await cm.receiveComment(getBusiness(BIZ), { platform: 'instagram', commentId: 'T1', fromId: 'U9', name: 'ada.eats', text: 'PRICE pls' });
  // Handled automatically by the rule.
  assert.equal(c.status, 'auto');
  // The public reply starts with their name and is one of the rule's replies.
  assert.match(c.reply.text, /^ada, (check your DMs 📩|sent you the prices!)$/);
  // The DM is the rule's text.
  assert.equal(c.dm.text, 'Shirts are ₦15,000.');
  // Both are only tests.
  assert.equal(c.reply.status + c.dm.status, 'testtest');
  // Meta wasn't contacted.
  assert.equal(calls.length, 0);
  // The rule's use count went up.
  assert.equal(cm.listRules(BIZ)[0].uses, 1);
  // The same comment delivered again is ignored.
  assert.equal(await cm.receiveComment(getBusiness(BIZ), { platform: 'instagram', commentId: 'T1', fromId: 'U9', text: 'PRICE pls' }), null);
});

// Test: other comments get an AI draft that waits for the owner, who can send or skip it.
test('other comments wait for the owner, who approves or skips the AI draft', async () => {
  // A question with no keyword.
  const c = await cm.receiveComment(getBusiness(BIZ), { platform: 'facebook', commentId: 'T2', fromId: 'U8', name: 'Tunde', text: 'Do you deliver to Abuja?' });
  // Waiting for review,
  assert.equal(c.status, 'review');
  // with a suggested reply that greets them.
  assert.match(c.draft, /^Hi Tunde!/);
  // The owner edits and sends it.
  const done = await cm.approveComment(c.id, 'Yes Tunde, we deliver nationwide!');
  // Replied, with the owner's words, as a test.
  assert.deepEqual([done.status, done.reply.text, done.reply.status], ['replied', 'Yes Tunde, we deliver nationwide!', 'test']);
  // Sending twice is refused.
  await assert.rejects(cm.approveComment(c.id, 'again'), /already been handled/);
  // Another comment can be skipped.
  const other = await cm.receiveComment(getBusiness(BIZ), { platform: 'facebook', commentId: 'T3', fromId: 'U7', text: 'nice' });
  // Skipped.
  assert.equal(cm.skipComment(other.id).status, 'skipped');
});

// Test: when connected, replies and DMs go to the right Meta addresses; "Try a comment" never does.
test('when connected, replies and DMs really go to Meta (but test comments never do)', async () => {
  // Connect the pretend Meta.
  connectMeta();
  // Forget earlier calls.
  calls.length = 0;
  // An Instagram follower comments PRICE.
  const c = await cm.receiveComment(getBusiness(BIZ), { platform: 'instagram', commentId: 'IC9', fromId: 'U5', name: 'tolu', text: 'price' });
  // Both really sent.
  assert.deepEqual([c.reply.status, c.dm.status], ['sent', 'sent']);
  // The public reply went under the Instagram comment.
  assert.equal(calls[0].path, '/IC9/replies');
  // The DM went through the Page as a Private Reply to that comment.
  assert.equal(calls[1].path, '/PAGE1/messages');
  // Addressed to the comment, not the person.
  assert.equal(JSON.parse(calls[1].fields.recipient).comment_id, 'IC9');
  // A Facebook comment approved by the owner goes under the Facebook comment.
  const f = await cm.receiveComment(getBusiness(BIZ), { platform: 'facebook', commentId: 'FC9', fromId: 'U4', text: 'Open on Sunday?' });
  // Approve the AI draft.
  await cm.approveComment(f.id);
  // It was posted under the comment.
  assert.equal(calls.at(-1).path, '/FC9/comments');
  // A "Try a comment" example is never sent, even when connected.
  calls.length = 0;
  // A pretend comment with the keyword.
  const t = await cm.receiveComment(getBusiness(BIZ), { platform: 'instagram', text: 'PRICE', name: 'Test' }, { simulated: true });
  // Only tests,
  assert.equal(t.reply.status, 'test');
  // and Meta wasn't contacted.
  assert.equal(calls.length, 0);
});

// Test: Facebook Messenger DMs to the connected Page are read, so the AI can answer them.
test('Messenger DMs to the connected Page are read', () => {
  // Connect, so the Page maps to BIZ.
  connectMeta();
  // A DM to the Page, and our own echo.
  const payload = { object: 'page', entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'PSID1' }, message: { mid: 'm1', text: 'Hi, are you open?' } }, { sender: { id: 'PAGE1' }, message: { mid: 'm2', text: 'Yes', is_echo: true } }] }] };
  // Only the customer's message is kept.
  const got = extractMessages(payload);
  // One message.
  assert.equal(got.length, 1);
  // A Messenger message for BIZ, from that person.
  assert.deepEqual([got[0].channel, got[0].businessId, got[0].from, got[0].text], ['messenger', BIZ, 'PSID1', 'Hi, are you open?']);
});
