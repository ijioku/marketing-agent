// Real posting to YouTube / YouTube Shorts through the official YouTube Data API v3.
// Uses Google OAuth 2.0 (a revocable refresh token, never the owner's Google password).
// Turned on by YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN + SOCIAL_LIVE_BUSINESS.
// Without those settings, YouTube stays in test mode and nothing leaves the server.

// The public demo business, which must never post for real.
import { DEMO_ID } from './demo.js';
// Read the uploaded video bytes from local disk or R2.
import { readMediaBytes } from './media.js';

// Allowed YouTube privacy values (defaults to "private" so testing on a spare channel is safe).
const VALID_PRIVACY = new Set(['public', 'unlisted', 'private']);

// Read the YouTube posting settings (read each time so tests can change them).
export function youtubeConfig() {
  // Which business this YouTube channel belongs to.
  const businessId = process.env.SOCIAL_LIVE_BUSINESS || '';
  // Google OAuth client id.
  const clientId = process.env.YOUTUBE_CLIENT_ID || '';
  // Google OAuth client secret (secret: only in .env or Render).
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET || '';
  // Google OAuth refresh token for the channel (secret: only in .env or Render).
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN || '';
  // Privacy setting for uploaded videos (private by default for safe testing).
  const rawPrivacy = (process.env.YOUTUBE_PRIVACY || 'private').trim().toLowerCase();
  const privacy = VALID_PRIVACY.has(rawPrivacy) ? rawPrivacy : 'private';
  // Google OAuth token endpoint (YOUTUBE_TOKEN_URL replaces it only in tests).
  const tokenUrl = process.env.YOUTUBE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
  // YouTube resumable upload base address (YOUTUBE_UPLOAD_BASE replaces it only in tests).
  const uploadBase = (process.env.YOUTUBE_UPLOAD_BASE || 'https://www.googleapis.com/upload/youtube/v3/videos').replace(/\/+$/, '');
  // Hand back all settings.
  return { businessId, clientId, clientSecret, refreshToken, privacy, tokenUrl, uploadBase };
}

// True when YouTube is configured for real posting for this business (never for the demo).
export function isYoutubeLive(businessId) {
  // Read settings.
  const c = youtubeConfig();
  // Require the business match and all three OAuth credentials.
  return Boolean(c.businessId && businessId === c.businessId && businessId !== DEMO_ID && c.clientId && c.clientSecret && c.refreshToken);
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
export async function postToYouTube({ caption, media, link }) {
  // YouTube only accepts videos.
  if (!media || media.kind !== 'video') throw new Error('YouTube Shorts only accepts videos.');
  // Read config and fetch the video bytes.
  const c = youtubeConfig();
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
