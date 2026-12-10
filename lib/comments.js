// Orikella Social, steps 6 and 7: replies to comments under Facebook and Instagram posts.
// - Keyword rules (step 7): the owner writes a rule once, e.g. "PRICE". Anyone who comments that word gets a
//   public reply (picked from a few variations so it doesn't look robotic) PLUS a private DM with the details.
//   Writing the rule is the owner's approval, so these go out straight away.
// - Every other comment (step 6): the AI drafts a reply and the owner approves, edits or skips it.
// TEST MODE: until a business is connected to Meta (docs/meta-setup.md), nothing leaves the server:
// each reply is recorded as "test". The "Try a comment" box uses the same path, so demos show the real flow.
// crypto: random ids and random reply picks.
import crypto from 'node:crypto';
// load/save: read and write stored data.
import { load, save } from './store.js';
// The AI comment writer and the made-up-price check.
import { writeCommentReply, unknownPrices } from './ai.js';
// Meta's API helper, the connection settings, and the "is this business live?" check.
import { graph, metaConfig, isLive } from './meta-publish.js';

// Where comments are stored.
const COMMENTS = 'social_comments';
// Where keyword rules are stored.
const RULES = 'social_rules';
// The time now as text.
const now = () => new Date().toISOString();
// Platform names for messages.
const LABEL = { facebook: 'Facebook', instagram: 'Instagram' };

// ---------- Reading Meta's webhook deliveries ----------

// Which business owns this Facebook Page or Instagram account (empty if it isn't ours).
export function businessForAccount(platform, accountId) {
  // The connection settings.
  const c = metaConfig();
  // Our Facebook Page.
  if (platform === 'facebook' && c.pageId && accountId === c.pageId) return c.businessId;
  // Our Instagram account.
  if (platform === 'instagram' && c.igId && accountId === c.igId) return c.businessId;
  // Not ours.
  return '';
}

// Turn Meta's nested webhook payload into simple new-comment items. Our own replies are left out.
export function extractComments(payload) {
  // The comments found.
  const out = [];
  // Each entry is one Page or Instagram account.
  for (const entry of payload?.entry || []) {
    // Each change in it.
    for (const ch of entry.changes || []) {
      // The change's details.
      const v = ch.value || {};
      // A new comment on a Facebook Page post.
      if (payload.object === 'page' && ch.field === 'feed' && v.item === 'comment' && v.verb === 'add') {
        // Keep the parts we need.
        out.push({ platform: 'facebook', accountId: String(entry.id || ''), commentId: String(v.comment_id || ''), postId: String(v.post_id || ''), fromId: String(v.from?.id || ''), name: String(v.from?.name || ''), text: String(v.message || '') });
      }
      // A new comment on an Instagram post.
      if (payload.object === 'instagram' && ch.field === 'comments') {
        // Keep the parts we need.
        out.push({ platform: 'instagram', accountId: String(entry.id || ''), commentId: String(v.id || ''), postId: String(v.media?.id || ''), fromId: String(v.from?.id || ''), name: String(v.from?.username || ''), text: String(v.text || '') });
      }
    }
  }
  // Keep real comments from other people (not our own replies), with sane ids and some text.
  return out.filter((c) => /^[\w.:-]{1,80}$/.test(c.commentId) && c.fromId && c.fromId !== c.accountId && c.text.trim());
}

// ---------- Keyword rules ----------

// A business's keyword rules.
export const listRules = (businessId) => load(RULES, []).filter((r) => r.businessId === businessId);

// Add a keyword rule. keyword = one word, replies = 1–5 public reply variations, dm = the private message.
export function addRule(businessId, { keyword, replies, dm } = {}) {
  // The keyword: trimmed, in capitals.
  const word = String(keyword || '').trim().toUpperCase();
  // One word of 2–30 letters or digits only.
  if (!/^[\p{L}\p{N}]{2,30}$/u.test(word)) throw new Error('The keyword must be one word of 2–30 letters or numbers, e.g. PRICE.');
  // The public reply variations: cleaned, non-empty, at most 5, each up to 300 characters.
  const variants = (Array.isArray(replies) ? replies : String(replies || '').split('\n')).map((r) => String(r).trim().slice(0, 300)).filter(Boolean).slice(0, 5);
  // At least one public reply.
  if (!variants.length) throw new Error('Write at least one public reply.');
  // The private message, up to 900 characters (Instagram's limit is about 1,000).
  const text = String(dm || '').trim().slice(0, 900);
  // A private message is required.
  if (!text) throw new Error('Write the private message (DM) to send.');
  // All rules.
  const all = load(RULES, []);
  // This business's rules.
  const mine = all.filter((r) => r.businessId === businessId);
  // At most 20 rules per business.
  if (mine.length >= 20) throw new Error('You can have up to 20 keyword rules.');
  // The same keyword twice would be confusing.
  if (mine.some((r) => r.keyword === word)) throw new Error(`There is already a rule for ${word}.`);
  // The new rule.
  const rule = { id: crypto.randomUUID(), businessId, keyword: word, replies: variants, dm: text, uses: 0, createdAt: now() };
  // Save it.
  save(RULES, [...all, rule]);
  // Hand it back.
  return rule;
}

// One rule by id (null if unknown). Used by the server to check who owns it.
export const getRule = (id) => load(RULES, []).find((r) => r.id === id) || null;

// Delete a rule.
export function deleteRule(id) {
  // Keep every rule except this one.
  save(RULES, load(RULES, []).filter((r) => r.id !== id));
}

// The first rule whose keyword appears in the comment as a whole word, any capitals ("price?" matches PRICE).
export function matchRule(businessId, text) {
  // The comment's words, in capitals.
  const words = new Set(String(text || '').toUpperCase().split(/[^\p{L}\p{N}]+/u));
  // The first matching rule, or null.
  return listRules(businessId).find((r) => words.has(r.keyword)) || null;
}

// ---------- Stored comments ----------

// A business's comments, newest first.
export const listComments = (businessId) => load(COMMENTS, []).filter((c) => c.businessId === businessId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

// One comment by id (null if unknown).
export const getComment = (id) => load(COMMENTS, []).find((c) => c.id === id) || null;

// Change some fields of one stored comment (re-reads first, so two updates never overwrite each other).
function updateComment(id, patch) {
  // All comments.
  const all = load(COMMENTS, []);
  // Find this one.
  const i = all.findIndex((c) => c.id === id);
  // Unknown: nothing to do.
  if (i < 0) return null;
  // Apply the changes.
  all[i] = { ...all[i], ...patch };
  // Save.
  save(COMMENTS, all);
  // Hand back the updated comment.
  return all[i];
}

// ---------- Sending ----------

// Post a public reply under the comment. Test mode (not connected, or a "Try a comment" example): only recorded.
async function sendPublicReply(c, text) {
  // Not connected for real: a test result, nothing leaves the server.
  if (c.simulated || !isLive(c.platform, c.businessId)) return { status: 'test', text, at: now() };
  // Facebook replies go under the comment; Instagram calls them "replies".
  const path = c.platform === 'facebook' ? `/${c.commentId}/comments` : `/${c.commentId}/replies`;
  // Send it to Meta.
  const r = await graph('POST', path, { message: text });
  // Report success.
  return { status: 'sent', text, id: r.id, at: now() };
}

// Send the commenter one private message (Meta's "Private Replies": one per comment, within 7 days).
async function sendPrivateReply(c, text) {
  // Not connected for real: a test result.
  if (c.simulated || !isLive(c.platform, c.businessId)) return { status: 'test', text, at: now() };
  // The Page id (Instagram private replies also go through the linked Page).
  const { pageId } = metaConfig();
  // Send it, addressed to the comment rather than the person (that's how Private Replies work).
  const r = await graph('POST', `/${pageId}/messages`, { recipient: JSON.stringify({ comment_id: c.commentId }), message: JSON.stringify({ text }) });
  // Report success.
  return { status: 'sent', text, id: r.message_id || '', at: now() };
}

// Turn a sending error into a "failed" result with Meta's reason.
const failed = (text, err) => ({ status: 'failed', text, note: String(err.message).slice(0, 200), at: now() });

// ---------- Handling a new comment ----------

// A new comment arrived (from Meta's webhook, or the "Try a comment" box). Returns the stored record.
export async function receiveComment(biz, item, { simulated = false } = {}) {
  // Meta can deliver the same comment twice: if we already have it, do nothing.
  if (item.commentId && load(COMMENTS, []).some((c) => c.commentId === item.commentId)) return null;
  // The stored record.
  const record = {
    // Our own id.
    id: crypto.randomUUID(),
    // The business it belongs to.
    businessId: biz.id,
    // facebook or instagram.
    platform: item.platform === 'instagram' ? 'instagram' : 'facebook',
    // Meta's ids (made up for "Try a comment" examples).
    commentId: item.commentId || `test-${crypto.randomUUID()}`,
    // The post it was left under.
    postId: item.postId || '',
    // Who left it.
    fromId: item.fromId || '',
    // Their name or username (shown as plain text only).
    name: String(item.name || '').slice(0, 60),
    // The comment, cut to 1,000 characters.
    text: String(item.text || '').trim().slice(0, 1000),
    // True for "Try a comment" examples: never sent to Meta.
    simulated,
    // review / replied / auto / skipped / spam / failed.
    status: 'new',
    // The AI's suggested reply.
    draft: '',
    // Warnings for the owner (e.g. a price that isn't in the profile).
    warnings: [],
    // The public reply that went out.
    reply: null,
    // The private message that went out (keyword rules only).
    dm: null,
    // The keyword rule that matched, if any.
    rule: '',
    // When it arrived.
    createdAt: now(),
  };
  // Save it straight away, so it's never lost even if the AI or Meta fails.
  save(COMMENTS, [...load(COMMENTS, []), record]);

  // A keyword rule matches: reply publicly and send the DM straight away.
  const rule = matchRule(biz.id, record.text);
  // Rule found:
  if (rule) {
    // Pick one of the public reply variations at random (with their first name if we know it).
    const first = record.name.split(/[\s_.]+/)[0].replace(/[^\p{L}'-]/gu, '').slice(0, 30);
    // The chosen reply, with "Hi Name!" in front when we have a name.
    const text = `${first ? `${first}, ` : ''}${rule.replies[crypto.randomInt(rule.replies.length)]}`;
    // Send the public reply (or record why it failed).
    const reply = await sendPublicReply(record, text).catch((err) => failed(text, err));
    // Send the DM (or record why it failed).
    const dm = await sendPrivateReply(record, rule.dm).catch((err) => failed(rule.dm, err));
    // Count how often the rule is used (shown to the owner).
    save(RULES, load(RULES, []).map((r) => (r.id === rule.id ? { ...r, uses: (r.uses || 0) + 1 } : r)));
    // Save the outcome: "auto" if both went out (or were tested), otherwise "failed".
    return updateComment(record.id, { rule: rule.keyword, reply, dm, status: reply.status === 'failed' || dm.status === 'failed' ? 'failed' : 'auto' });
  }

  // No rule: ask the AI for a suggested reply for the owner to approve.
  const { reply: draft } = await writeCommentReply(biz, record);
  // The AI thinks it's spam or abuse: park it, nothing is sent.
  if (draft.trim().toUpperCase() === 'SKIP') return updateComment(record.id, { status: 'spam' });
  // Warn the owner about prices that aren't in the business profile.
  const warnings = unknownPrices(biz, draft).map((p) => `${p} isn't in your business profile. Check it before sending.`);
  // Wait for the owner's review.
  return updateComment(record.id, { status: 'review', draft, warnings });
}

// The owner approved a reply (maybe edited): post it under the comment.
export async function approveComment(id, text) {
  // The comment.
  const c = getComment(id);
  // Unknown: nothing to do.
  if (!c) return null;
  // Only comments waiting for review (or a failed attempt) can be replied to.
  if (!['review', 'failed', 'spam'].includes(c.status)) throw new Error('This comment has already been handled.');
  // The reply text: the owner's edit, or the AI draft.
  const reply = String(text ?? c.draft).trim().slice(0, 1000);
  // A reply needs text.
  if (!reply) throw new Error('Write a reply first.');
  // Send it (or record why it failed).
  const result = await sendPublicReply(c, reply).catch((err) => failed(reply, err));
  // Save the outcome.
  return updateComment(id, { reply: result, draft: reply, status: result.status === 'failed' ? 'failed' : 'replied' });
}

// The owner chose not to reply.
export function skipComment(id) {
  // Mark it as skipped.
  return updateComment(id, { status: 'skipped' });
}

// Ask the AI for a fresh suggested reply.
export async function redraftComment(id, biz) {
  // The comment.
  const c = getComment(id);
  // Unknown: nothing to do.
  if (!c) return null;
  // A new draft.
  const { reply: draft } = await writeCommentReply(biz, c);
  // Save it with fresh price warnings, ready for review.
  return updateComment(id, { draft, status: 'review', warnings: unknownPrices(biz, draft).map((p) => `${p} isn't in your business profile. Check it before sending.`) });
}

// Platform label for messages (e.g. "Instagram").
export const platformLabel = (p) => LABEL[p] || p;
