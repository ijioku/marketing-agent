// Real posting to YouTube / YouTube Shorts through the official YouTube Data API v3.
// Uses Google OAuth 2.0 (a revocable refresh token, never the owner's Google password).
// Turned on by YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN + SOCIAL_LIVE_BUSINESS.
// Without those settings, YouTube stays in test mode and nothing leaves the server.

// The public demo business, which must never post for real.
import { DEMO_ID } from './demo.js';
// Read the uploaded video bytes from local disk or R2.
import { readMediaBytes } from './media.js';
// Per-business stored OAuth connections (multi-client support).
import { getConnection } from './social-connections.js';

// Allowed YouTube privacy values (defaults to "private" so testing on a spare channel is safe).
const VALID_PRIVACY = new Set(['public', 'unlisted', 'private']);

// Read the YouTube posting settings for a business (per-business connection first, then env fallback).
export function youtubeConfig(businessId = '') {
  const conn = businessId ? getConnection(businessId, 'youtube') : null;
  const envBiz = process.env.SOCIAL_LIVE_BUSINESS || '';
  const useEnv = Boolean(envBiz && (!businessId || businessId === envBiz));
  const clientId = conn?.clientId || (useEnv ? process.env.YOUTUBE_CLIENT_ID || '' : '');
  const clientSecret = conn?.clientSecret || (useEnv ? process.env.YOUTUBE_CLIENT_SECRET || '' : '');
  const refreshToken = conn?.refreshToken || (useEnv ? process.env.YOUTUBE_REFRESH_TOKEN || '' : '');
  const rawPrivacy = (conn?.privacy || process.env.YOUTUBE_PRIVACY || 'private').trim().toLowerCase();
  const privacy = VALID_PRIVACY.has(rawPrivacy) ? rawPrivacy : 'private';
  const tokenUrl = process.env.YOUTUBE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
  const uploadBase = (process.env.YOUTUBE_UPLOAD_BASE || 'https://www.googleapis.com/upload/youtube/v3/videos').replace(/\/+$/, '');
  return { businessId: businessId || envBiz, clientId, clientSecret, refreshToken, privacy, tokenUrl, uploadBase };
}

// True when YouTube is configured for real posting for this business (never for the demo).
export function isYoutubeLive(businessId) {
  if (!businessId || businessId === DEMO_ID) return false;
  const c = youtubeConfig(businessId);
  return Boolean(c.clientId && c.clientSecret && c.refreshToken);
}

// Exchange the stored refresh token for a short-lived Google access token.
async function getAccessToken(c) {
  // Standard OAuth 2.0 refresh_token request.
  const form = new URLSearchParams({
    client_id: c.clientId,
    client_secret: c.clientSecret,
    refresh_token: c.refreshToken,
    grant_type: 'refresh_token',
  });
  // Call Google's token endpoint.
  const res = await fetch(c.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  // Read JSON response.
  const data = await res.json().catch(() => ({}));
  // Surface a plain-English error without leaking any secret.
  if (!res.ok || !data.access_token) {
    throw new Error(`YouTube login failed: ${String(data.error_description || data.error || `HTTP ${res.status}`).slice(0, 180)}`);
  }
  // Return the short-lived access token.
  return data.access_token;
}

// Upload a video to YouTube using the official resumable upload flow.
export async function postToYouTube({ caption, media, link, businessId = '' }) {
  // YouTube only accepts videos.
  if (!media || media.kind !== 'video') throw new Error('YouTube Shorts only accepts videos.');
  // Read config for this business and fetch the video bytes.
  const c = youtubeConfig(businessId);
  const bytes = await readMediaBytes(media, link);
  // Get a fresh OAuth access token.
  const accessToken = await getAccessToken(c);

  // First line of the caption is the title (max 100 chars); full caption is the description.
  const lines = String(caption || '').trim().split('\n');
  const title = (lines[0] || 'New video').trim().slice(0, 100);
  const description = String(caption || '').trim().slice(0, 5000);

  // Step 1: start a resumable upload session with video metadata.
  const initRes = await fetch(`${c.uploadBase}?uploadType=resumable&part=snippet,status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(bytes.length),
      'X-Upload-Content-Type': media.mime || 'video/mp4',
    },
    body: JSON.stringify({
      snippet: { title, description },
      status: { privacyStatus: c.privacy, selfDeclaredMadeForKids: false },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  // Read the upload URL from the Location header.
  const uploadUrl = initRes.headers.get('location');
  if (!initRes.ok || !uploadUrl) {
    const err = await initRes.json().catch(() => ({}));
    throw new Error(`YouTube said: ${String(err.error?.message || `HTTP ${initRes.status}`).slice(0, 180)}`);
  }

  // Step 2: upload the raw video bytes to the resumable session URL.
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': media.mime || 'video/mp4',
      'Content-Length': String(bytes.length),
    },
    body: bytes,
    signal: AbortSignal.timeout(180_000),
  });
  const data = await putRes.json().catch(() => ({}));
  if (!putRes.ok || !data.id) {
    throw new Error(`YouTube upload failed: ${String(data.error?.message || `HTTP ${putRes.status}`).slice(0, 180)}`);
  }
  // Return the published YouTube video id and link.
  return { id: data.id, url: `https://www.youtube.com/watch?v=${data.id}` };
}
