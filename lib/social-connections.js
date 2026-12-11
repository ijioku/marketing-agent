// Per-business OAuth connection store for OriPost (multi-client support).
// Stores revocable platform OAuth tokens per business in store.js (Postgres via DATABASE_URL, or local JSON).
// Security: NEVER stores user passwords; NEVER returns raw tokens to the browser (only masked status).

import { load, save } from './store.js';
import { DEMO_ID } from './demo.js';

const KEY = 'social_connections';
const VALID_PLATFORMS = new Set(['facebook', 'instagram', 'youtube', 'tiktok']);

// Read raw connection record for one business + platform (server-side only; never send to browser).
export function getConnection(businessId, platform) {
  if (!businessId || businessId === DEMO_ID || !VALID_PLATFORMS.has(platform)) return null;
  const all = load(KEY, {});
  return all?.[businessId]?.[platform] || null;
}

// Read safe, masked connection status for all 4 platforms of a business (safe to send to the UI).
export function listConnections(businessId) {
  const out = {};
  for (const p of VALID_PLATFORMS) {
    const c = getConnection(businessId, p);
    out[p] = c
      ? { connected: true, label: c.label || '', accountId: c.accountId || '', connectedAt: c.connectedAt || '' }
      : { connected: false, label: '', accountId: '', connectedAt: '' };
  }
  return out;
}

// Save a revocable OAuth connection for one business + platform (rejects demo and empty credentials).
export function saveConnection(businessId, platform, data = {}) {
  if (!businessId || businessId === DEMO_ID) throw new Error('Connections cannot be saved on the demo business.');
  if (!VALID_PLATFORMS.has(platform)) throw new Error('Unknown platform.');
  const clean = (v, max = 500) => String(v || '').trim().slice(0, max);

  let record;
  if (platform === 'facebook') {
    const pageId = clean(data.pageId, 80);
    const token = clean(data.token, 1000);
    if (!pageId || !token) throw new Error('Enter both the Facebook Page ID and Page access token.');
    record = { pageId, token, accountId: pageId, label: clean(data.label, 80) || `Page ${pageId.slice(-4)}`, connectedAt: new Date().toISOString() };
  } else if (platform === 'instagram') {
    const igId = clean(data.igId, 80);
    const token = clean(data.token, 1000);
    if (!igId || !token) throw new Error('Enter both the Instagram Business ID and access token.');
    record = { igId, token, accountId: igId, label: clean(data.label, 80) || `IG ${igId.slice(-4)}`, connectedAt: new Date().toISOString() };
  } else if (platform === 'youtube') {
    const clientId = clean(data.clientId, 200);
    const clientSecret = clean(data.clientSecret, 200);
    const refreshToken = clean(data.refreshToken, 1000);
    const privacy = ['public', 'unlisted', 'private'].includes(clean(data.privacy, 20).toLowerCase()) ? clean(data.privacy, 20).toLowerCase() : 'private';
    if (!clientId || !clientSecret || !refreshToken) throw new Error('Enter YouTube Client ID, Client Secret, and Refresh Token.');
    record = { clientId, clientSecret, refreshToken, privacy, accountId: clientId.slice(0, 12), label: clean(data.label, 80) || `YouTube (${privacy})`, connectedAt: new Date().toISOString() };
  } else if (platform === 'tiktok') {
    const accessToken = clean(data.accessToken, 1000);
    const clientKey = clean(data.clientKey, 200);
    const clientSecret = clean(data.clientSecret, 200);
    const refreshToken = clean(data.refreshToken, 1000);
    const privacy = ['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'PUBLIC_TO_EVERYONE'].includes(clean(data.privacy, 40).toUpperCase())
      ? clean(data.privacy, 40).toUpperCase()
      : 'SELF_ONLY';
    if (!accessToken && !(clientKey && clientSecret && refreshToken)) {
      throw new Error('Enter a TikTok access token, or Client Key + Client Secret + Refresh Token.');
    }
    record = { accessToken, clientKey, clientSecret, refreshToken, privacy, accountId: 'tiktok', label: clean(data.label, 80) || `TikTok (${privacy})`, connectedAt: new Date().toISOString() };
  }

  const all = load(KEY, {});
  all[businessId] = { ...(all[businessId] || {}), [platform]: record };
  save(KEY, all);
  return listConnections(businessId)[platform];
}

// Disconnect (delete) one platform's OAuth token for a business.
export function deleteConnection(businessId, platform) {
  if (!businessId || !VALID_PLATFORMS.has(platform)) return false;
  const all = load(KEY, {});
  if (!all?.[businessId]?.[platform]) return false;
  delete all[businessId][platform];
  save(KEY, all);
  return true;
}
