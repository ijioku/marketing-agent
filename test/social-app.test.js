// Tests for Ori Post as its own product (APP_MODE=social).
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
test('the dashboard page turns into Ori Post', () => {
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

// Test: the app name on phones, and other pages, say Ori Post.
test('the home-screen app and other pages are renamed', () => {
  // The installed app is called Ori Post.
  assert.equal(socialManifest.name, 'Ori Post');
  // Privacy and terms pages get the new name.
  assert.equal(brand('Privacy policy · Marketing Agent'), 'Privacy policy · Ori Post');
});

// Test: Ori Post's standalone Calm Breeze screens, palette, and CSP rules are intact.
test('Ori Post Calm Breeze screens have all 5 views, approved colours, and no inline scripts', () => {
  // Read Ori Post's own HTML and CSS files.
  const oriHtml = fs.readFileSync(new URL('../public/oripost.html', import.meta.url), 'utf8');
  const oriCss = fs.readFileSync(new URL('../public/oripost.css', import.meta.url), 'utf8');
  // Page uses Ori Post assets, its own post-and-send logo, and social app mode.
  assert.match(oriHtml, /<html lang="en" data-app="social">/);
  assert.match(oriHtml, /href="\/oripost\.css"/);
  assert.match(oriHtml, /src="\/oripost\.js"/);
  assert.match(oriHtml, /src="\/oripost-icon\.svg"/);
  assert.ok(!oriHtml.includes('Marketing Agent'));
  // All 5 main screens plus Business setup are present.
  for (const panel of ['home', 'post', 'inbox', 'calendar', 'results', 'setup']) {
    assert.ok(oriHtml.includes(`data-panel="${panel}"`), `missing panel ${panel}`);
  }
  // Install app button and PWA update bar are kept.
  assert.ok(oriHtml.includes('data-install'));
  assert.ok(oriHtml.includes('id="updateBar"'));
  // Strict CSP: no inline executable <script> blocks (only JSON-LD and external src scripts).
  const scripts = [...oriHtml.matchAll(/<script\b([^>]*)>/gi)].map((m) => m[1]);
  for (const attrs of scripts) {
    assert.ok(attrs.includes('src=') || attrs.includes('application/ld+json'), `unexpected inline script: <script${attrs}>`);
  }
  // Approved Calm Breeze light & dark palette tokens are present.
  for (const hex of ['#f7f4ee', '#fffdf9', '#16a3b4', '#2f7ff0', '#eaf5f7', '#fff1ec', '#8a3b25', '#0d1620', '#142230', '#1b2d3d', '#1bb3c4', '#4a8ff5', '#3a2620', '#ffb59f']) {
    assert.ok(oriCss.includes(hex), `missing Calm Breeze colour ${hex}`);
  }
  // Motion respects prefers-reduced-motion.
  assert.ok(oriCss.includes('prefers-reduced-motion'));
});
