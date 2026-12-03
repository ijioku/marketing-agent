// Orikella Social, step 2: the weekly post planner.
// The AI drafts 7 posts (Monday to Sunday of next week) from the business profile.
// The owner edits, approves or skips each one. TEST MODE: nothing is ever posted from here.
// crypto: random ids.
import crypto from 'node:crypto';
// load/save: read and write stored data.
import { load, save } from './store.js';
// Read a business profile.
import { getBusiness } from './businesses.js';
// The AI writer, the day names and the cleaning helpers.
import { writeWeekPosts, WEEK_DAYS, cleanHashtags, cleanTime, unknownPrices } from './ai.js';

// The time now as text.
const now = () => new Date().toISOString();
// The statuses a post can have.
const POST_STATUSES = ['review', 'approved', 'skipped'];

// The date (YYYY-MM-DD) of next Monday in Lagos time (UTC+1), so a plan is always for the coming week.
export function nextMondayLagos(from = new Date()) {
  // Shift the clock to Lagos time (one hour ahead of UTC).
  const lagos = new Date(from.getTime() + 60 * 60 * 1000);
  // Day of the week in Lagos: 0 = Sunday, 1 = Monday ... 6 = Saturday.
  const day = lagos.getUTCDay();
  // Days until the next Monday (a Monday counts forward a full week).
  const ahead = ((8 - day) % 7) || 7;
  // Move forward that many days.
  lagos.setUTCDate(lagos.getUTCDate() + ahead);
  // Keep only the date part.
  return lagos.toISOString().slice(0, 10);
}

// Add n days to a YYYY-MM-DD date and return the new date in the same format.
const addDays = (date, n) => {
  // Read the date at midday UTC (avoids any daylight-saving edge cases).
  const d = new Date(`${date}T12:00:00Z`);
  // Move it n days.
  d.setUTCDate(d.getUTCDate() + n);
  // Back to YYYY-MM-DD.
  return d.toISOString().slice(0, 10);
};

// Count a list of posts by status, e.g. { review: 5, approved: 2 }.
const countBy = (posts) => posts.reduce((acc, p) => ((acc[p.status] = (acc[p.status] || 0) + 1), acc), {});

// Add a price warning to a post when its caption mentions a naira amount the profile doesn't have.
function withWarning(biz, post) {
  // Amounts in the caption that aren't in the business profile.
  const unknown = biz ? unknownPrices(biz, post.caption) : [];
  // A plain-English warning, or none.
  return { ...post, warning: unknown.length ? `Check the price: ${unknown.join(', ')} is not in your business profile.` : '' };
}

// Make a new week plan: the AI writes 7 posts and they wait for the owner's review.
export async function createWeekPlan(businessId, { focus } = {}) {
  // Load the business profile.
  const biz = getBusiness(businessId);
  // Unknown business: refuse.
  if (!biz) throw new Error('Business not found');
  // Keep the owner's focus short and clean.
  const cleanFocus = String(focus || '').trim().slice(0, 300);
  // The Monday the plan starts on.
  const weekStart = nextMondayLagos();
  // Ask the AI (or the offline writer) for the 7 posts.
  const { posts, mode } = await writeWeekPosts(biz, cleanFocus);

  // The plan record.
  const plan = { id: crypto.randomUUID(), businessId, focus: cleanFocus, weekStart, mode, createdAt: now() };
  // One record per post, with its day, date and "waiting for review" status.
  const records = posts.map((p, i) =>
    // Add a price warning if the caption has a price not in the profile.
    withWarning(biz, {
      // A random id for the post.
      id: crypto.randomUUID(),
      // Which plan it belongs to.
      planId: plan.id,
      // Which business it belongs to.
      businessId,
      // Monday is day 0, Sunday is day 6.
      day: WEEK_DAYS[i],
      // Its date: the Monday plus i days.
      date: addDays(weekStart, i),
      // The posting time, e.g. 18:00.
      time: p.time,
      // The kind of post, e.g. Behind the scenes.
      theme: p.theme,
      // The caption text.
      caption: p.caption,
      // The hashtags list.
      hashtags: p.hashtags,
      // Which real photo the owner should use.
      photoIdea: p.photoIdea,
      // Every post starts waiting for the owner.
      status: 'review',
      // When it was last changed.
      updatedAt: now(),
    })
  );

  // Save the plan with the others.
  save('social_plans', [...load('social_plans', []), plan]);
  // Save its posts with the others.
  save('social_posts', [...load('social_posts', []), ...records]);
  // Hand back the plan with its posts.
  return { ...plan, posts: records, counts: countBy(records) };
}

// A business's plans, newest first, each with how many posts are waiting, approved or skipped.
export function listWeekPlans(businessId) {
  // Load all posts once.
  const posts = load('social_posts', []);
  // Load the plans...
  return load('social_plans', [])
    // ...only this business's...
    .filter((p) => p.businessId === businessId)
    // ...newest first...
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    // ...with counts added.
    .map((p) => ({ ...p, counts: countBy(posts.filter((x) => x.planId === p.id)) }));
}

// One plan with its 7 posts in day order (null if unknown).
export function getWeekPlan(id) {
  // Find the plan.
  const plan = load('social_plans', []).find((p) => p.id === id);
  // Unknown: null.
  if (!plan) return null;
  // Its posts, Monday first.
  const posts = load('social_posts', []).filter((x) => x.planId === id).sort((a, b) => a.date.localeCompare(b.date));
  // Everything together.
  return { ...plan, posts, counts: countBy(posts) };
}

// One post by id (null if unknown). Used by the server to check who owns it.
export function getPost(id) {
  // Find the post with this id in the saved list.
  return load('social_posts', []).find((p) => p.id === id) || null;
}

// The owner edits a post and/or approves or skips it. Only these fields can change.
export function updatePost(id, { caption, hashtags, time, photoIdea, status } = {}) {
  // Load all posts.
  const all = load('social_posts', []);
  // Find this one.
  const i = all.findIndex((p) => p.id === id);
  // Unknown: error.
  if (i < 0) throw new Error('Post not found');
  // A copy to change.
  const post = { ...all[i] };
  // New caption, if given (empty captions aren't allowed; max 2,200 characters, Instagram's limit).
  if (typeof caption === 'string') {
    // Trim it.
    const text = caption.trim();
    // Refuse an empty caption.
    if (!text) throw new Error('A post needs a caption.');
    // Keep at most 2,200 characters.
    post.caption = text.slice(0, 2200);
  }
  // New hashtags, if given, cleaned.
  if (hashtags !== undefined) post.hashtags = cleanHashtags(hashtags);
  // New time, if given and valid (otherwise keep the old one).
  if (time !== undefined) post.time = cleanTime(time, post.time);
  // New photo idea, if given (max 300 characters).
  if (typeof photoIdea === 'string') post.photoIdea = photoIdea.trim().slice(0, 300);
  // New status, if given:
  if (status !== undefined) {
    // only review, approved or skipped.
    if (!POST_STATUSES.includes(status)) throw new Error('Bad status');
    // Set it.
    post.status = status;
  }
  // Re-check prices against the profile after the edit, and note the time.
  all[i] = { ...withWarning(getBusiness(post.businessId), post), updatedAt: now() };
  // Save.
  save('social_posts', all);
  // Hand it back.
  return all[i];
}

// Approve every post in a plan that is still waiting. Returns how many were approved.
export function approveAllPosts(planId) {
  // Load all posts.
  const all = load('social_posts', []);
  // How many were approved.
  let n = 0;
  // For each of this plan's waiting posts:
  for (const p of all) {
    // Only this plan's posts that are still waiting:
    if (p.planId === planId && p.status === 'review') {
      // approve it, note the time, count it.
      p.status = 'approved';
      // note the time,
      p.updatedAt = now();
      // and count it.
      n++;
    }
  }
  // Save.
  save('social_posts', all);
  // How many.
  return n;
}

// Delete a plan and its posts (e.g. the owner wants a fresh start).
export function deleteWeekPlan(id) {
  // Load all plans.
  const plans = load('social_plans', []);
  // Not found: nothing deleted.
  if (!plans.some((p) => p.id === id)) return false;
  // Save every plan except this one.
  save('social_plans', plans.filter((p) => p.id !== id));
  // Save every post except this plan's.
  save('social_posts', load('social_posts', []).filter((p) => p.planId !== id));
  // Done.
  return true;
}
