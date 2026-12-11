// Tests for multi-client per-business OAuth connections (social-connections.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-conn-'));
process.env.DATA_DIR = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const { listConnections, saveConnection, deleteConnection } = await import('../lib/social-connections.js');
const { isPlatformLive } = await import('../lib/publisher.js');
const { DEMO_ID } = await import('../lib/demo.js');

test('multiple businesses can connect separate social accounts and raw tokens are never leaked by listConnections', () => {
  // Business A connects Facebook; Business B connects YouTube.
  const aFb = saveConnection('biz-alpha', 'facebook', { pageId: '111222', token: 'secret-fb-tok-A', label: 'Alpha Page' });
  const bYt = saveConnection('biz-beta', 'youtube', { clientId: 'cid-B', clientSecret: 'csec-B', refreshToken: 'rtok-B', label: 'Beta Channel' });

  assert.equal(aFb.connected, true);
  assert.equal(bYt.connected, true);
  // Each business is independently live on its own connected platform.
  assert.equal(isPlatformLive('facebook', 'biz-alpha'), true);
  assert.equal(isPlatformLive('facebook', 'biz-beta'), false);
  assert.equal(isPlatformLive('youtube', 'biz-beta'), true);
  assert.equal(isPlatformLive('youtube', 'biz-alpha'), false);

  // Masked listConnections NEVER exposes raw OAuth tokens or secrets.
  const rawJson = JSON.stringify({ a: listConnections('biz-alpha'), b: listConnections('biz-beta') });
  assert.ok(!rawJson.includes('secret-fb-tok-A'));
  assert.ok(!rawJson.includes('csec-B'));
  assert.ok(!rawJson.includes('rtok-B'));

  // Disconnect works cleanly.
  assert.equal(deleteConnection('biz-alpha', 'facebook'), true);
  assert.equal(isPlatformLive('facebook', 'biz-alpha'), false);
});

test('demo business can never save live OAuth connections', () => {
  assert.throws(() => saveConnection(DEMO_ID, 'facebook', { pageId: '123', token: 'tok' }), /demo business/);
});
