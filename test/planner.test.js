// Tests for the Orikella Social weekly post planner (run with: npm test).
// They use a throw-away data folder and no AI key, so nothing real is touched or posted.
// Built-in Node test tools: test() and assert.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
// fs/os/path: make and remove the throw-away folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A fresh temporary data folder for this test run.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-test-'));
// Point the app's storage at it and make sure the AI is off (offline mode) BEFORE loading the app code.
process.env.DATA_DIR = TMP;
delete process.env.AI_API_KEY;
delete process.env.DATABASE_URL;

// Load the app code after the settings above (dynamic import keeps that order).
const { initStore } = await import('../lib/store.js');
const { getBusiness } = await import('../lib/businesses.js');
const { unknownPrices, cleanHashtags, cleanTime } = await import('../lib/ai.js');
const planner = await import('../lib/planner.js');

// A sample business that ships with the app.
const BIZ = 'glow-lounge-lekki';

// Open the file storage before the tests.
before(async () => { await initStore(); });
// Delete the throw-away folder afterwards.
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('next Monday is always a Monday in the future (Lagos time)', () => {
  // A Wednesday: next Monday is 5 days later.
  assert.equal(planner.nextMondayLagos(new Date('2026-12-02T10:00:00Z')), '2026-12-07');
  // A Monday morning: the plan is for the FOLLOWING Monday.
  assert.equal(planner.nextMondayLagos(new Date('2026-12-07T08:00:00Z')), '2026-12-14');
  // Sunday 23:30 UTC is already Monday 00:30 in Lagos, so the next Monday is a week later.
  assert.equal(planner.nextMondayLagos(new Date('2026-12-06T23:30:00Z')), '2026-12-14');
});

test('hashtags and times are cleaned', () => {
  // Spaces, commas, missing # and duplicates are tidied; symbols are removed.
  assert.deepEqual(cleanHashtags('lagos, #Lekki  #lagos hair-care'), ['#lagos', '#Lekki', '#haircare']);
  // At most 8 tags.
  assert.equal(cleanHashtags('a b c d e f g h i j').length, 8);
  // Valid times stay, bad ones fall back.
  assert.equal(cleanTime('09:15'), '09:15');
  assert.equal(cleanTime('25:00'), '18:00');
  assert.equal(cleanTime('<script>', '12:30'), '12:30');
});

test('prices not in the profile are flagged', () => {
  // A tiny profile with one real price.
  const biz = { name: 'Test Spa', services: [{ name: 'Massage', price: '₦25,000' }] };
  // The real price is fine, written either way.
  assert.deepEqual(unknownPrices(biz, 'Massage now ₦25,000!'), []);
  assert.deepEqual(unknownPrices(biz, 'Only N25000.'), []);
  // A made-up price is caught, even if its digits are inside a real one ("5,000" vs "25,000").
  assert.deepEqual(unknownPrices(biz, 'Promo: ₦5,000 off'), ['₦5,000']);
});

test('planning a week makes 7 posts, Monday to Sunday, all waiting for review', async () => {
  // Plan with a focus.
  const plan = await planner.createWeekPlan(BIZ, { focus: 'Christmas glam packages' });
  // Offline mode (no AI key in tests).
  assert.equal(plan.mode, 'offline');
  // Exactly 7 posts.
  assert.equal(plan.posts.length, 7);
  // Monday first, Sunday last, on consecutive dates.
  assert.equal(plan.posts[0].day, 'Monday');
  assert.equal(plan.posts[6].day, 'Sunday');
  assert.equal(plan.posts[0].date, plan.weekStart);
  // Every post has a caption, a valid time, hashtags and a photo idea, and waits for review.
  for (const p of plan.posts) {
    assert.ok(p.caption.length > 10);
    assert.match(p.time, /^\d\d:\d\d$/);
    assert.ok(p.hashtags.length >= 1);
    assert.ok(p.photoIdea);
    assert.equal(p.status, 'review');
  }
  // The owner's focus is used.
  assert.ok(plan.posts.some((p) => p.caption.includes('Christmas glam packages')));
  // Offline posts only use the profile, so no price warnings.
  assert.ok(plan.posts.every((p) => !p.warning));
  // The count says 7 waiting.
  assert.deepEqual(plan.counts, { review: 7 });
});

test('the owner can edit, approve, skip and approve-all; bad input is refused', async () => {
  // A new plan to work on.
  const plan = await planner.createWeekPlan(BIZ, {});
  const [mon, tue, wed] = plan.posts;
  // Edit Monday's caption with a made-up price and approve it.
  const edited = planner.updatePost(mon.id, { caption: 'Big sale ₦1,234 only!', hashtags: 'glow lekki', time: '10:00', status: 'approved' });
  assert.equal(edited.status, 'approved');
  assert.equal(edited.time, '10:00');
  assert.deepEqual(edited.hashtags, ['#glow', '#lekki']);
  // The made-up price gets a warning.
  assert.match(edited.warning, /₦1,234/);
  // Skip Tuesday.
  assert.equal(planner.updatePost(tue.id, { status: 'skipped' }).status, 'skipped');
  // Fields that aren't allowed (like the business id) are ignored.
  assert.equal(planner.updatePost(wed.id, { businessId: 'someone-else' }).businessId, BIZ);
  // Empty captions and unknown statuses are refused.
  assert.throws(() => planner.updatePost(wed.id, { caption: '   ' }), /needs a caption/);
  assert.throws(() => planner.updatePost(wed.id, { status: 'posted' }), /Bad status/);
  // Approve all: the 5 still waiting become approved.
  assert.equal(planner.approveAllPosts(plan.id), 5);
  assert.deepEqual(planner.getWeekPlan(plan.id).counts, { approved: 6, skipped: 1 });
});

test('plans are listed per business and can be deleted', async () => {
  // Plans so far belong to the sample salon only.
  const list = planner.listWeekPlans(BIZ);
  assert.ok(list.length >= 2);
  assert.equal(planner.listWeekPlans('mama-ks-kitchen').length, 0);
  // Delete one: it and its posts are gone.
  assert.equal(planner.deleteWeekPlan(list[0].id), true);
  assert.equal(planner.getWeekPlan(list[0].id), null);
  assert.equal(planner.listWeekPlans(BIZ).length, list.length - 1);
  // Unknown business can't be planned.
  await assert.rejects(planner.createWeekPlan('no-such-biz', {}), /not found/);
  // The sample profile was untouched.
  assert.equal(getBusiness(BIZ).id, BIZ);
});
