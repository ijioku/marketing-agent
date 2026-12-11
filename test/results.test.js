// Tests for the Orikella Social Results tab numbers (lib/results.js).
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

// A fresh temporary data folder, set BEFORE the app code loads.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'results-test-'));
// Point the app's storage at the throw-away folder.
process.env.DATA_DIR = TMP;
// No AI and no database.
delete process.env.AI_API_KEY;
// No database: use local files.
delete process.env.DATABASE_URL;
// Nothing connected to Meta.
for (const k of ['SOCIAL_LIVE_BUSINESS', 'FACEBOOK_PAGE_ID', 'FACEBOOK_PAGE_TOKEN', 'INSTAGRAM_BUSINESS_ID']) delete process.env[k];

// Load the app code after the settings above.
const { initStore, save, appendMessages } = await import('../lib/store.js');
// The code being tested.
const { socialResults, RESULT_MINUTES } = await import('../lib/results.js');
// The demo reset, to check the demo hotel has real-looking numbers.
const { resetDemo, DEMO_ID } = await import('../lib/demo.js');

// The business used in the tests.
const BIZ = 'results-biz';
// A date-time `d` days ago.
const daysAgo = (d) => new Date(Date.now() - d * 86_400_000).toISOString();

// Before the tests: open storage.
before(async () => { await initStore(); });
// After the tests: delete the throw-away folder.
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// Test: posts, comments and DMs are counted only inside the chosen period.
test('results count posts, comments and DMs inside the period', () => {
  // Three posts: one 2 days ago to 4 platforms, one 20 days ago to 2, one scheduled; plus another business's post.
  save('social_publish', [
    // Recent post to 4 platforms.
    { id: 'p1', businessId: BIZ, status: 'done', sentAt: daysAgo(2), createdAt: daysAgo(2), results: { instagram: { status: 'test' }, facebook: { status: 'test' }, tiktok: { status: 'test' }, youtube: { status: 'failed' } } },
    // Older post to 2 platforms.
    { id: 'p2', businessId: BIZ, status: 'partly', sentAt: daysAgo(20), createdAt: daysAgo(20), results: { instagram: { status: 'posted' }, facebook: { status: 'test' } } },
    // Scheduled post (not sent yet).
    { id: 'p3', businessId: BIZ, status: 'scheduled', scheduledAt: daysAgo(-1), createdAt: daysAgo(0), results: {} },
    // Another business: must not be counted.
    { id: 'p4', businessId: 'someone-else', status: 'done', sentAt: daysAgo(1), createdAt: daysAgo(1), results: { instagram: { status: 'test' } } },
  ]);
  // Comments: one keyword auto-reply with a DM (1 minute later), one approved (30 minutes later), one waiting, one too old.
  save('social_comments', [
    // Auto-replied by a keyword rule.
    { id: 'c1', businessId: BIZ, status: 'auto', createdAt: daysAgo(1), reply: { status: 'test', at: new Date(Date.parse(daysAgo(1)) + 60_000).toISOString() }, dm: { status: 'test' } },
    // Approved by the owner.
    { id: 'c2', businessId: BIZ, status: 'replied', createdAt: daysAgo(3), reply: { status: 'test', at: new Date(Date.parse(daysAgo(3)) + 30 * 60_000).toISOString() }, dm: null },
    // Waiting.
    { id: 'c3', businessId: BIZ, status: 'review', createdAt: daysAgo(4), reply: null, dm: null },
    // Older than 30 days.
    { id: 'c4', businessId: BIZ, status: 'auto', createdAt: daysAgo(40), reply: { status: 'test', at: daysAgo(40) }, dm: { status: 'test' } },
  ]);
  // One keyword rule used 5 times.
  save('social_rules', [{ id: 'r1', businessId: BIZ, keyword: 'PRICE', replies: ['x'], dm: 'y', uses: 5 }]);
  // An Instagram DM with two assistant replies, and a website chat (not a social DM).
  appendMessages(BIZ, 'ig-1', [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello!' }, { role: 'user', content: 'Price?' }, { role: 'assistant', content: '₦15,000' }], 'instagram');
  // Website chat: ignored by Results.
  appendMessages(BIZ, 'web-1', [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello!' }], 'website');

  // The last 30 days.
  const r = socialResults(BIZ, 30);
  // Two uploads sent; 5 successful platform posts (the failed YouTube one doesn't count); 1 scheduled; 2 posting days.
  assert.deepEqual([r.posts.sent, r.posts.platformPosts, r.posts.scheduled, r.posts.daysPosted], [2, 5, 1, 2]);
  // Instagram: 1 live, 1 test.
  assert.deepEqual(r.posts.byPlatform.instagram, { live: 1, test: 1 });
  // 30 days = 4 whole weekly bars.
  assert.equal(r.posts.weeks.length, 4);
  // The bars add up to the posts sent.
  assert.equal(r.posts.weeks.reduce((n, w) => n + w.posts, 0), 2);
  // Comments: 3 in the period, 1 auto, 1 approved, 1 waiting, 1 keyword DM.
  assert.deepEqual([r.comments.received, r.comments.auto, r.comments.approved, r.comments.waiting, r.comments.keywordDms], [3, 1, 1, 1, 1]);
  // The middle reply time of 1 and 30 minutes is 15.5 minutes.
  assert.equal(r.comments.medianReplyMinutes, 15.5);
  // The top rule.
  assert.deepEqual(r.comments.topRules, [{ keyword: 'PRICE', uses: 5 }]);
  // DMs: one Instagram person, two replies; the website chat is ignored.
  assert.deepEqual([r.dms.people, r.dms.replies, r.dms.byChannel.instagram], [1, 2, 1]);
  // Hours saved = (5 posts × 4 + 2 replies × 2 + 1 keyword DM × 3 + 2 DM replies × 2) minutes.
  const mins = 5 * RESULT_MINUTES.postPerPlatform + 2 * RESULT_MINUTES.commentReply + 1 * RESULT_MINUTES.keywordDm + 2 * RESULT_MINUTES.dmReply;
  // Rounded to one decimal place.
  assert.equal(r.hoursSaved, Math.round((mins / 60) * 10) / 10);
  // Not connected: test mode.
  assert.equal(r.live, false);

  // The last 7 days: the 20-day-old post drops out.
  const week = socialResults(BIZ, 7);
  // One upload, 3 platform posts, one weekly bar.
  assert.deepEqual([week.posts.sent, week.posts.platformPosts, week.posts.weeks.length], [1, 3, 1]);
  // A strange period falls back to 30 days.
  assert.equal(socialResults(BIZ, '9999').days, 30);
});

// Test: the demo hotel starts with a month of posts, so the Results tab looks real in client demos.
test('the demo hotel has real-looking results after a reset', () => {
  // Rebuild the demo data.
  resetDemo();
  // Its last 30 days.
  const r = socialResults(DEMO_ID, 30);
  // Several uploads went out on several days, and two are scheduled.
  assert.ok(r.posts.sent >= 8);
  // Two scheduled.
  assert.equal(r.posts.scheduled, 2);
  // Comments were answered.
  assert.ok(r.comments.auto + r.comments.approved >= 2);
  // And some time was saved.
  assert.ok(r.hoursSaved > 1);
});
