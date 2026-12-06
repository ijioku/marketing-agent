// Tests for Orikella Social as its own product (APP_MODE=social).
// Built-in Node test tool.
import { test } from 'node:test';
// assert: checks that results are what we expect.
import assert from 'node:assert/strict';
// fs: read the dashboard page.
import fs from 'node:fs';

// Turn social mode on before the code loads.
process.env.APP_MODE = 'social';
// The code being tested.
const { SOCIAL_APP, socialHtml, socialManifest, brand } = await import('../lib/social-app.js');
// The real dashboard page.
const page = fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8');

// Test: every text swap still finds its text in admin.html (otherwise the server would refuse to start).
test('the dashboard page turns into Orikella Social', () => {
  // Social mode is on.
  assert.equal(SOCIAL_APP, true);
  // Make the social version (throws if any text is missing).
  const html = socialHtml(page);
  // The page is marked as social, so the styles and script switch over.
  assert.match(html, /<html lang="en" data-app="social">/);
  // The new headline is there.
  assert.match(html, /Post once\. Everywhere\./);
  // The old product name is gone everywhere.
  assert.ok(!html.includes('Marketing Agent'));
  // The old hotel-chat headline is gone.
  assert.ok(!html.includes('Never leave a customer on read'));
});

// Test: the app name on phones, and other pages, say Orikella Social.
test('the home-screen app and other pages are renamed', () => {
  // The installed app is called Orikella Social.
  assert.equal(socialManifest.name, 'Orikella Social');
  // Privacy and terms pages get the new name.
  assert.equal(brand('Privacy policy · Marketing Agent'), 'Privacy policy · Orikella Social');
});
