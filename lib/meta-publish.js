// Real posting to a Facebook Page and its linked Instagram account, through Meta's official Graph API.
// Turned on by four settings (see docs/meta-setup.md). Without them, nothing here runs and posts stay in test mode.
// Safety:
// - Only ONE business (SOCIAL_LIVE_BUSINESS) posts for real; every other business, and the public demo, stays in test mode.
// - The Page token is sent in the request body, never in a web address, so it doesn't end up in logs.
// - Photos and videos are given to Meta as short-lived signed R2 links (Meta downloads them; we never make the bucket public).

// The public demo business, which must never post for real.
import { DEMO_ID } from './demo.js';
// Per-business stored OAuth connections (multi-client support).
import { getConnection } from './social-connections.js';

// Read the Meta posting settings for a business (per-business connection first, then env fallback).
export function metaConfig(businessId = '') {
  // Check if this specific business has its own stored Facebook or Instagram OAuth connection.
  const fbConn = businessId ? getConnection(businessId, 'facebook') : null;
  const igConn = businessId ? getConnection(businessId, 'instagram') : null;
  // Env fallback (single-business setup).
  const envBiz = process.env.SOCIAL_LIVE_BUSINESS || '';
  const useEnv = Boolean(envBiz && (!businessId || businessId === envBiz));
  const pageId = fbConn?.pageId || (useEnv ? process.env.FACEBOOK_PAGE_ID || '' : '');
  const token = fbConn?.token || igConn?.token || (useEnv ? process.env.FACEBOOK_PAGE_TOKEN || '' : '');
  const igId = igConn?.igId || (useEnv ? process.env.INSTAGRAM_BUSINESS_ID || '' : '');
  // Meta's API address (META_GRAPH_BASE replaces it only in tests).
  const base = (process.env.META_GRAPH_BASE || `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || 'v21.0'}`).replace(/\/+$/, '');
  return { businessId: businessId || envBiz, pageId, token, fbToken: fbConn?.token || token, igToken: igConn?.token || token, igId, base };
}

// Is this platform posting for real for this business?
export function isLive(platform, businessId) {
  if (!businessId || businessId === DEMO_ID) return false;
  const c = metaConfig(businessId);
  if (platform === 'facebook') return Boolean(c.pageId && c.fbToken);
  if (platform === 'instagram') return Boolean(c.igId && c.igToken);
  return false;
}

// Which business is live and on which platforms (for the dashboard and the startup log).
export function liveSummary() {
  // The settings.
  const c = metaConfig();
  // The live platforms for the named business.
  const platforms = ['facebook', 'instagram'].filter((p) => isLive(p, c.businessId));
  // Hand back the business and its live platforms (empty list = nothing live).
  return { businessId: platforms.length ? c.businessId : '', platforms };
}

// Wait a number of milliseconds.
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// How long to wait between "is the video ready?" checks (META_POLL_MS shortens it only in tests).
const pollMs = () => Number(process.env.META_POLL_MS) || 5000;

// Call Meta's API. method = GET or POST, path = e.g. "/123/feed", fields = what to send. Also used for comment replies.
export async function graph(method, path, fields = {}, tokenOverride = '') {
  // The settings.
  const c = metaConfig();
  const tok = tokenOverride || c.token;
  // The full address.
  const url = new URL(c.base + path);
  // The fields plus the token, as a form.
  const form = new URLSearchParams({ ...fields, access_token: tok });
  // The request: POST sends the form as the body; GET has no body, so the token goes in a header instead of the address.
  const res = await fetch(method === 'GET' ? `${url}?${new URLSearchParams(fields)}` : url, {
    // GET or POST.
    method,
    // GET: the token in a header. POST: the form type.
    headers: method === 'GET' ? { Authorization: `Bearer ${tok}` } : { 'Content-Type': 'application/x-www-form-urlencoded' },
    // POST: the form (with the token) as the body.
    body: method === 'GET' ? undefined : form,
    // Give up after 60 seconds.
    signal: AbortSignal.timeout(60_000),
  });
  // Read Meta's answer (empty object if it isn't JSON).
  const data = await res.json().catch(() => ({}));
  // Meta refused: throw its own explanation (it's plain English, and never contains our token).
  if (!res.ok || data.error) throw new Error(`Meta said: ${String(data.error?.message || `HTTP ${res.status}`).slice(0, 200)}`);
  // Hand back the answer.
  return data;
}

// Post to the Facebook Page. caption = the text, media = the upload record (or null), link = its signed R2 link.
export async function postToFacebook({ caption, media, link, businessId = '' }) {
  // The Page id and token for this business.
  const { pageId, fbToken } = metaConfig(businessId);
  // The answer from Meta.
  let r;
  // Text only: a normal Page post.
  if (!media) r = await graph('POST', `/${pageId}/feed`, { message: caption }, fbToken);
  // A photo: Meta downloads it from the link.
  else if (media.kind === 'image') r = await graph('POST', `/${pageId}/photos`, { url: link, caption }, fbToken);
  // A video: Meta downloads it from the link.
  else r = await graph('POST', `/${pageId}/videos`, { file_url: link, description: caption }, fbToken);
  // The post's id (photos return post_id too, which opens the post itself).
  const id = r.post_id || r.id;
  // Hand back the id and a link to view it.
  return { id, url: `https://www.facebook.com/${id}` };
}

// Post to Instagram: make a "container", wait until Meta has processed it, then publish it.
export async function postToInstagram({ caption, media, link, businessId = '' }) {
  // The Instagram account id and token for this business.
  const { igId, igToken } = metaConfig(businessId);
  // Instagram always needs a photo or video.
  if (!media || !link) throw new Error('Instagram needs a photo or video.');
  // Step 1: hand Meta the file link and caption (videos go up as Reels).
  const box = await graph('POST', `/${igId}/media`, media.kind === 'image' ? { image_url: link, caption } : { media_type: 'REELS', video_url: link, caption }, igToken);
  // Step 2: check up to 18 times (about 90 seconds) until Meta says it's ready.
  for (let i = 0; i < 18; i++) {
    // Ask how processing is going.
    const s = await graph('GET', `/${box.id}`, { fields: 'status_code' }, igToken);
    // Ready: stop waiting.
    if (s.status_code === 'FINISHED') break;
    // Meta couldn't process the file: give up with a clear reason.
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('Instagram could not process this file. Try a shorter video or a JPG photo.');
    // Last try and still not ready: give up.
    if (i === 17) throw new Error('Instagram took too long to process the video. Please try again.');
    // Wait a moment before checking again.
    await wait(pollMs());
  }
  // Step 3: publish it.
  const pub = await graph('POST', `/${igId}/media_publish`, { creation_id: box.id }, igToken);
  // Ask for the post's public link (if that fails, still report success without a link).
  const info = await graph('GET', `/${pub.id}`, { fields: 'permalink' }, igToken).catch(() => ({}));
  // Hand back the id and link.
  return { id: pub.id, url: info.permalink || '' };
}
