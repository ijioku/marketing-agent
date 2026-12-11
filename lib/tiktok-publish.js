// Real posting to TikTok through the official TikTok Content Posting API v2 (FILE_UPLOAD).
// Uses TikTok OAuth 2.0 (a revocable token, never the owner's TikTok password).
// Defaults to privacy_level "SELF_ONLY" so it works immediately in TikTok Sandbox testing before public audit.
// Turned on by TIKTOK_ACCESS_TOKEN (or TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET + TIKTOK_REFRESH_TOKEN) + SOCIAL_LIVE_BUSINESS.

// The public demo business, which must never post for real.
import { DEMO_ID } from './demo.js';
// Read the uploaded video bytes from local disk or R2.
import { readMediaBytes } from './media.js';

// Allowed TikTok privacy levels.
const VALID_PRIVACY = new Set(['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'PUBLIC_TO_EVERYONE']);

// Read the TikTok posting settings (read each time so tests can change them).
export function tiktokConfig() {
  // Which business this TikTok account belongs to.
  const businessId = process.env.SOCIAL_LIVE_BUSINESS || '';
  // Direct OAuth access token (short-lived, handy for quick sandbox tests).
  const accessToken = process.env.TIKTOK_ACCESS_TOKEN || '';
  // OAuth refresh credentials (for automatic token renewal without re-login).
  const clientKey = process.env.TIKTOK_CLIENT_KEY || '';
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET || '';
  const refreshToken = process.env.TIKTOK_REFRESH_TOKEN || '';
  // Privacy level (SELF_ONLY is required by TikTok Sandbox until app audit passes).
  const rawPrivacy = (process.env.TIKTOK_PRIVACY || 'SELF_ONLY').trim().toUpperCase();
  const privacy = VALID_PRIVACY.has(rawPrivacy) ? rawPrivacy : 'SELF_ONLY';
  // TikTok API base address (TIKTOK_API_BASE replaces it only in tests).
  const apiBase = (process.env.TIKTOK_API_BASE || 'https://open.tiktokapis.com').replace(/\/+$/, '');
  // Hand back all settings.
  return { businessId, accessToken, clientKey, clientSecret, refreshToken, privacy, apiBase };
}

// True when TikTok is configured for real posting for this business (never for the demo).
export function isTiktokLive(businessId) {
  // Read settings.
  const c = tiktokConfig();
  // Require business match plus either an access token or a complete refresh-token trio.
  const hasAuth = Boolean(c.accessToken || (c.clientKey && c.clientSecret && c.refreshToken));
  return Boolean(c.businessId && businessId === c.businessId && businessId !== DEMO_ID && hasAuth);
}

// Get a valid TikTok access token (uses refresh token if configured, else the static access token).
async function getAccessToken(c) {
  // Refresh flow takes priority so tokens stay fresh automatically.
  if (c.clientKey && c.clientSecret && c.refreshToken) {
    const form = new URLSearchParams({
      client_key: c.clientKey,
      client_secret: c.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: c.refreshToken,
    });
    const res = await fetch(`${c.apiBase}/v2/oauth/token/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(`TikTok login failed: ${String(data.error_description || data.error || `HTTP ${res.status}`).slice(0, 180)}`);
    }
    return data.access_token;
  }
  // Fallback: direct access token from environment.
  return c.accessToken;
}

// Upload a video to TikTok using Content Posting API v2 (FILE_UPLOAD, single chunk up to 50 MB).
export async function postToTikTok({ caption, media, link }) {
  // TikTok only accepts videos.
  if (!media || media.kind !== 'video') throw new Error('TikTok only accepts videos.');
  // Read config and load video bytes.
  const c = tiktokConfig();
  const bytes = await readMediaBytes(media, link);
  // Get OAuth access token.
  const accessToken = await getAccessToken(c);

  // Step 1: initialize the direct FILE_UPLOAD session.
  const initRes = await fetch(`${c.apiBase}/v2/post/publish/video/init/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      post_info: {
        title: String(caption || '').trim().slice(0, 2200),
        privacy_level: c.privacy,
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: {
        source: 'FILE_UPLOAD',
        video_size: bytes.length,
        chunk_size: bytes.length,
        total_chunk_count: 1,
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const initData = await initRes.json().catch(() => ({}));
  // TikTok returns error.code === 'ok' on success.
  const errCode = initData.error?.code;
  if (!initRes.ok || (errCode && errCode !== 'ok') || !initData.data?.upload_url) {
    throw new Error(`TikTok said: ${String(initData.error?.message || errCode || `HTTP ${initRes.status}`).slice(0, 180)}`);
  }

  // Step 2: PUT the raw video bytes to TikTok's upload_url with the required Content-Range header.
  const putRes = await fetch(initData.data.upload_url, {
    method: 'PUT',
    headers: {
      'Content-Type': media.mime || 'video/mp4',
      'Content-Length': String(bytes.length),
      'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}`,
    },
    body: bytes,
    signal: AbortSignal.timeout(180_000),
  });
  if (!putRes.ok) {
    throw new Error(`TikTok video upload failed (HTTP ${putRes.status}).`);
  }
  // Return TikTok's publish_id (TikTok finishes processing asynchronously into the account's profile/inbox).
  return { id: initData.data.publish_id || '', url: '' };
}
