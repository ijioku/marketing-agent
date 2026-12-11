// Tests for real YouTube Shorts and TikTok video posting (with a local mock HTTP server, so nothing touches the internet).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolated temp data folder so tests never touch real data.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-video-pub-'));
process.env.DATA_DIR = dir;

// Start a local mock server that pretends to be Google OAuth, YouTube Data API v3, and TikTok API v2.
const calls = [];
let mockFail = '';
const mockServer = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    calls.push({ method: req.method, url: req.url, headers: req.headers, size: body.length, text: body.toString('utf8').slice(0, 300) });
    const port = mockServer.address().port;

    // Google OAuth token refresh endpoint.
    if (req.url === '/oauth/token') {
      if (mockFail === 'yt-auth') { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error_description: 'Token revoked' })); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ access_token: 'yt-fresh-token', expires_in: 3600 }));
    }
    // YouTube resumable upload init.
    if (req.url.startsWith('/yt/videos?uploadType=resumable')) {
      res.writeHead(200, { Location: `http://127.0.0.1:${port}/yt/upload-session-1` });
      return res.end();
    }
    // YouTube resumable PUT bytes.
    if (req.url === '/yt/upload-session-1' && req.method === 'PUT') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 'ytVid123' }));
    }
    // TikTok OAuth token refresh.
    if (req.url === '/v2/oauth/token/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ access_token: 'tt-fresh-token' }));
    }
    // TikTok Content Posting API init.
    if (req.url === '/v2/post/publish/video/init/') {
      if (mockFail === 'tt-init') { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { code: 'spam_risk_too_many_posts', message: 'Too many posts' } })); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: { publish_id: 'ttPub999', upload_url: `http://127.0.0.1:${port}/tt/upload-1` }, error: { code: 'ok' } }));
    }
    // TikTok raw video PUT.
    if (req.url === '/tt/upload-1' && req.method === 'PUT') {
      res.writeHead(201);
      return res.end();
    }
    res.writeHead(404);
    res.end();
  });
});

let baseUrl = '';
before(async () => {
  await new Promise((ok) => mockServer.listen(0, '127.0.0.1', ok));
  baseUrl = `http://127.0.0.1:${mockServer.address().port}`;
});

after(() => {
  mockServer.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// Load the modules under test after DATA_DIR is set.
const { saveMedia } = await import('../lib/media.js');
const { createPublish, isPlatformLive, allLiveSummary } = await import('../lib/publisher.js');
const { DEMO_ID } = await import('../lib/demo.js');

// Minimal valid MP4 header bytes ("....ftypisom") accepted by saveMedia.
const MP4_BYTES = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32]);

function clearEnv() {
  for (const k of ['SOCIAL_LIVE_BUSINESS', 'YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN', 'YOUTUBE_TOKEN_URL', 'YOUTUBE_UPLOAD_BASE', 'TIKTOK_ACCESS_TOKEN', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REFRESH_TOKEN', 'TIKTOK_API_BASE']) {
    delete process.env[k];
  }
  mockFail = '';
  calls.length = 0;
}

test('without YouTube or TikTok settings, both stay in test mode and never hit the network', () => {
  clearEnv();
  assert.equal(isPlatformLive('youtube', 'my-shop'), false);
  assert.equal(isPlatformLive('tiktok', 'my-shop'), false);
  assert.deepEqual(allLiveSummary(), { businessId: '', platforms: [] });
});

test('only SOCIAL_LIVE_BUSINESS is live for YouTube/TikTok, never the demo business', () => {
  clearEnv();
  process.env.SOCIAL_LIVE_BUSINESS = 'my-shop';
  process.env.YOUTUBE_CLIENT_ID = 'cid';
  process.env.YOUTUBE_CLIENT_SECRET = 'csec';
  process.env.YOUTUBE_REFRESH_TOKEN = 'rtok';
  process.env.TIKTOK_ACCESS_TOKEN = 'ttok';
  assert.equal(isPlatformLive('youtube', 'my-shop'), true);
  assert.equal(isPlatformLive('tiktok', 'my-shop'), true);
  assert.equal(isPlatformLive('youtube', DEMO_ID), false);
  assert.equal(isPlatformLive('tiktok', 'other-shop'), false);
  assert.deepEqual(allLiveSummary(), { businessId: 'my-shop', platforms: ['tiktok', 'youtube'] });
});

test('a video posts to both YouTube Shorts and TikTok via their official APIs', async () => {
  clearEnv();
  process.env.SOCIAL_LIVE_BUSINESS = 'my-shop';
  process.env.YOUTUBE_CLIENT_ID = 'cid';
  process.env.YOUTUBE_CLIENT_SECRET = 'csec';
  process.env.YOUTUBE_REFRESH_TOKEN = 'rtok';
  process.env.YOUTUBE_TOKEN_URL = `${baseUrl}/oauth/token`;
  process.env.YOUTUBE_UPLOAD_BASE = `${baseUrl}/yt/videos`;
  process.env.TIKTOK_CLIENT_KEY = 'tk';
  process.env.TIKTOK_CLIENT_SECRET = 'ts';
  process.env.TIKTOK_REFRESH_TOKEN = 'tr';
  process.env.TIKTOK_API_BASE = baseUrl;

  const media = await saveMedia('my-shop', MP4_BYTES, 'promo.mp4');
  const pub = await createPublish('my-shop', {
    caption: 'Jollof Friday Special\nOrder before 8pm #LagosFood',
    mediaId: media.id,
    platforms: ['youtube', 'tiktok'],
  });

  assert.equal(pub.status, 'done');
  assert.equal(pub.results.youtube.status, 'posted');
  assert.equal(pub.results.youtube.postId, 'ytVid123');
  assert.equal(pub.results.youtube.url, 'https://www.youtube.com/watch?v=ytVid123');
  assert.equal(pub.results.tiktok.status, 'posted');
  assert.equal(pub.results.tiktok.postId, 'ttPub999');
  // Verify TikTok PUT sent the required Content-Range header.
  const ttPut = calls.find((c) => c.url === '/tt/upload-1' && c.method === 'PUT');
  assert.equal(ttPut.headers['content-range'], `bytes 0-${MP4_BYTES.length - 1}/${MP4_BYTES.length}`);
});

test('a failure on TikTok does not stop YouTube from posting', async () => {
  clearEnv();
  process.env.SOCIAL_LIVE_BUSINESS = 'my-shop';
  process.env.YOUTUBE_CLIENT_ID = 'cid';
  process.env.YOUTUBE_CLIENT_SECRET = 'csec';
  process.env.YOUTUBE_REFRESH_TOKEN = 'rtok';
  process.env.YOUTUBE_TOKEN_URL = `${baseUrl}/oauth/token`;
  process.env.YOUTUBE_UPLOAD_BASE = `${baseUrl}/yt/videos`;
  process.env.TIKTOK_ACCESS_TOKEN = 'tt-direct';
  process.env.TIKTOK_API_BASE = baseUrl;
  mockFail = 'tt-init';

  const media = await saveMedia('my-shop', MP4_BYTES, 'promo2.mp4');
  const pub = await createPublish('my-shop', {
    caption: 'Weekend special',
    mediaId: media.id,
    platforms: ['youtube', 'tiktok'],
  });

  assert.equal(pub.status, 'partly');
  assert.equal(pub.results.youtube.status, 'posted');
  assert.equal(pub.results.tiktok.status, 'failed');
  assert.match(pub.results.tiktok.note, /Too many posts/);
});
