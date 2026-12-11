// Orikella Social "Results": the numbers a business owner (or a client in a demo) wants to see.
// How many posts went out and where, how many comments and DMs were answered, how fast, and the time saved.
// Everything is counted from data the app already stores; nothing new is collected.
// In test mode the posts and replies were only recorded, so the dashboard labels them "would have gone out".

// The business's posts from "New post".
import { listPublish } from './publisher.js';
// The business's comments and keyword rules.
import { listComments, listRules } from './comments.js';
// The business's chat conversations (DMs).
import { listConversations } from './store.js';
// Which platforms post for real for this business.
import { isLive } from './meta-publish.js';

// One day in milliseconds.
const DAY = 86_400_000;
// The DM channels counted on the Results page (the website chat belongs to the Marketing Agent).
const DM_CHANNELS = ['instagram', 'messenger', 'whatsapp'];
// Minutes saved per job, kept deliberately modest so the estimate is believable:
const MINUTES = {
  // uploading and pasting one post on one platform by hand,
  postPerPlatform: 4,
  // reading a comment and typing a reply,
  commentReply: 2,
  // sending a keyword DM by hand (copy the price list, open the chat, paste),
  keywordDm: 3,
  // answering one DM message.
  dmReply: 2,
};

// Is a date-time (text) inside the window that starts at `since` (ms) and ends now?
const inWindow = (iso, since) => Boolean(iso) && Date.parse(iso) >= since;

// The middle value of a list of numbers (null if the list is empty).
function median(nums) {
  // Nothing to measure.
  if (!nums.length) return null;
  // Sort a copy, smallest first.
  const s = [...nums].sort((a, b) => a - b);
  // The middle position.
  const mid = Math.floor(s.length / 2);
  // Odd count: the middle one; even count: the average of the two middle ones.
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Work out the Results for one business over the last `days` days (7, 30 or 90; anything else becomes 30).
export function socialResults(businessId, days = 30, at = Date.now()) {
  // Only allow the three periods the page offers.
  const period = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  // The start of the window.
  const since = at - period * DAY;

  // ---- Posts ----
  // All of this business's posts.
  const posts = listPublish(businessId);
  // Posts sent in the window (fully or partly).
  const sent = posts.filter((p) => ['done', 'partly'].includes(p.status) && inWindow(p.sentAt, since));
  // Posts waiting for their scheduled time.
  const scheduled = posts.filter((p) => p.status === 'scheduled').length;
  // Per platform: how many went out for real, and how many were test-mode only.
  const byPlatform = {};
  // Count each platform result of each sent post.
  for (const p of sent) {
    // Each platform the post went to.
    for (const [platform, r] of Object.entries(p.results || {})) {
      // Start the counter for this platform.
      byPlatform[platform] ??= { live: 0, test: 0 };
      // Really posted.
      if (r.status === 'posted') byPlatform[platform].live += 1;
      // Recorded in test mode.
      else if (r.status === 'test') byPlatform[platform].test += 1;
    }
  }
  // Total platform posts (one post to 4 platforms counts as 4).
  const platformPosts = Object.values(byPlatform).reduce((n, c) => n + c.live + c.test, 0);
  // The calendar days (YYYY-MM-DD) on which something was sent.
  const postDays = new Set(sent.map((p) => p.sentAt.slice(0, 10)));
  // How many whole weeks fit in the period (7 days = 1, 30 = 4, 90 = 12), so no bar reaches outside it.
  const weekCount = Math.floor(period / 7);
  // Posts per week, oldest week first, for the little bar chart.
  const weeks = Array.from({ length: weekCount }, (_, i) => {
    // This week's end (newest week ends now).
    const end = at - (weekCount - 1 - i) * 7 * DAY;
    // Its start.
    const start = end - 7 * DAY;
    // How many posts were sent in that week.
    return { start: new Date(start).toISOString(), posts: sent.filter((p) => Date.parse(p.sentAt) > start && Date.parse(p.sentAt) <= end).length };
  });

  // ---- Comments ----
  // Comments received in the window.
  const comments = listComments(businessId).filter((c) => inWindow(c.createdAt, since));
  // Answered automatically by a keyword rule.
  const auto = comments.filter((c) => c.status === 'auto').length;
  // Answered by the owner (approved AI reply).
  const approved = comments.filter((c) => c.status === 'replied').length;
  // Still waiting for the owner.
  const waiting = comments.filter((c) => c.status === 'review' || c.status === 'failed').length;
  // Keyword DMs that went out (or were recorded in test mode).
  const keywordDms = comments.filter((c) => c.dm && c.dm.status !== 'failed').length;
  // Minutes between each comment and its reply.
  const replyMinutes = comments.filter((c) => c.reply?.at && c.reply.status !== 'failed').map((c) => Math.max(0, (Date.parse(c.reply.at) - Date.parse(c.createdAt)) / 60_000));
  // The keyword rules, most used first (top 3).
  const topRules = listRules(businessId).sort((a, b) => (b.uses || 0) - (a.uses || 0)).slice(0, 3).map((r) => ({ keyword: r.keyword, uses: r.uses || 0 }));

  // ---- DMs ----
  // Social DM conversations active in the window.
  const convos = listConversations(businessId).filter((c) => DM_CHANNELS.includes(c.channel) && inWindow(c.updatedAt, since));
  // People who sent a DM.
  const dmPeople = convos.length;
  // Replies the assistant sent in the window.
  const dmReplies = convos.reduce((n, c) => n + c.messages.filter((m) => m.role === 'assistant' && inWindow(m.at, since)).length, 0);
  // DM conversations per channel.
  const dmByChannel = Object.fromEntries(DM_CHANNELS.map((ch) => [ch, convos.filter((c) => c.channel === ch).length]));

  // ---- Time saved (an estimate) ----
  // Each job's minutes, added up.
  const minutes = platformPosts * MINUTES.postPerPlatform + (auto + approved) * MINUTES.commentReply + keywordDms * MINUTES.keywordDm + dmReplies * MINUTES.dmReply;

  // Is anything live for this business? (Otherwise the page says "would have gone out".)
  const live = isLive('facebook', businessId) || isLive('instagram', businessId);

  // Hand back the Results.
  return {
    // The period in days.
    days: period,
    // Live or test mode.
    live,
    // The post numbers.
    posts: { sent: sent.length, platformPosts, scheduled, daysPosted: postDays.size, byPlatform, weeks },
    // The comment numbers.
    comments: { received: comments.length, auto, approved, waiting, keywordDms, medianReplyMinutes: median(replyMinutes), topRules },
    // The DM numbers.
    dms: { people: dmPeople, replies: dmReplies, byChannel: dmByChannel },
    // Estimated hours saved, to one decimal place.
    hoursSaved: Math.round((minutes / 60) * 10) / 10,
  };
}

// Kept for tests: the minutes used for each job in the time-saved estimate.
export const RESULT_MINUTES = MINUTES;
