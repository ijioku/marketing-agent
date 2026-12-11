// Ori Post ("Calm Breeze") client script: sign-in, Home, Post + Week planner,
// Inbox (Comments + DMs + Keyword rules), Calendar (Week/Month), Results, Setup, and PWA updates.
// Talks to the exact same /api/admin/... routes as the Marketing Agent dashboard.

// Current business id and cached server data.
let bizId = '';
let STATUS = null;
let ME = null;
let PLANS = [];
let PUBLISHES = [];
let COMMENTS = [];
let RESULTS_30 = null;
// Active business's masked OAuth connections (multi-client support).
let CONNECTIONS = {};
let RESULTS_DAYS = 30;
let currentScreen = 'home';
// Tracks whether Google Sign-In has finished initializing.
let googleReady = false;

// Short DOM helpers (textContent only — never innerHTML — to prevent XSS).
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

// True if the user prefers reduced motion.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Turn an ISO timestamp into a friendly relative label like "5 min ago" or "Yesterday".
const ago = (iso) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!(m >= 0)) return fmt(iso);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'Yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
};

// Format an ISO timestamp in the visitor's local date and time.
const fmt = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
// Format a local Date object as YYYY-MM-DD for calendar grouping.
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Format a YYYY-MM-DD string as "Monday 14 Dec".
const dayLabel = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
// Format a local Date object as short time like "6:00 pm".
const fmtTime = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// Call the dashboard API with cookies and JSON handling.
async function api(path, opts = {}) {
  const res = await fetch(`/api/admin${path}`, {
    ...opts,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  // Session expired while inside the app: return to sign-in.
  if (res.status === 401 && path !== '/login' && !$('#app').classList.contains('hidden')) {
    showLogin('Your session ended. Please sign in again.');
  }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

// Show sign-in screen and hide the dashboard.
function showLogin(message = '') {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  loginMessage(message, false);
}

// ---------- Theme: System / Dark / Light ----------
const THEMES = [['system', 'System'], ['dark', 'Dark'], ['light', 'Light']];

// Sync the <meta name="color-scheme"> tag and root data-theme attribute.
function applyTheme(key) {
  const valid = key === 'dark' || key === 'light' ? key : 'system';
  document.documentElement.dataset.theme = valid;
  // Keep <meta name="color-scheme"> aligned so native browser UI matches immediately.
  const meta = $('meta[name="color-scheme"]');
  if (meta) meta.content = valid === 'system' ? 'light dark' : valid;
  paintThemeSwitches();
  if (typeof renderGoogle === 'function') renderGoogle();
}

// Render and update every System / Dark / Light switch on the page.
function paintThemeSwitches() {
  const current = document.documentElement.dataset.theme || 'system';
  $$('[data-theme-switch]').forEach((box) => {
    if (!box.children.length) {
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'Colour theme');
      for (const [key, label] of THEMES) {
        const b = el('button', label);
        b.type = 'button';
        b.dataset.themeSet = key;
        b.addEventListener('click', () => {
          try {
            if (key === 'system') localStorage.removeItem('ma-theme');
            else localStorage.setItem('ma-theme', key);
          } catch {}
          applyTheme(key);
        });
        box.append(b);
      }
    }
    box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === current)));
  });
}

// Initialise theme switches and keep multiple tabs in sync via the storage event.
applyTheme(document.documentElement.dataset.theme || 'system');
window.addEventListener('storage', (e) => {
  if (e.key === 'ma-theme') applyTheme(e.newValue || 'system');
});

// ---------- Sign-in, Forgot password, Reset password, Google ----------
function showView(name) {
  for (const v of ['signin', 'forgot', 'reset']) {
    $(`#view${v[0].toUpperCase()}${v.slice(1)}`).classList.toggle('hidden', v !== name);
  }
}
document.addEventListener('click', (e) => {
  const v = e.target.closest('[data-view]')?.dataset.view;
  if (v) showView(v);
});
function loginMessage(text, ok = false) {
  const m = $('#loginErr');
  m.className = `msg ${ok ? 'ok' : 'err'}`;
  m.textContent = text;
}

// Forgot password view and submission.
$('#forgotLink').addEventListener('click', () => {
  $('#forgotEmail').value = $('#user').value.trim();
  $('#forgotMsg').textContent = '';
  showView('forgot');
  $('#forgotEmail').focus();
});
$('#forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#forgotBtn'), msg = $('#forgotMsg');
  btn.disabled = true;
  try {
    const r = await api('/forgot', { method: 'POST', body: JSON.stringify({ email: $('#forgotEmail').value.trim() }) });
    msg.className = 'msg ok';
    msg.textContent = r.message;
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
  btn.disabled = false;
});

// Password reset link (#reset=<64-hex-token>).
let resetToken = (location.hash.match(/^#reset=([a-f0-9]{64})$/) || [])[1] || '';
if (resetToken) {
  history.replaceState(null, '', location.pathname);
  showView('reset');
}
$('#resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#resetMsg');
  if ($('#newPw').value !== $('#newPw2').value) {
    msg.className = 'msg err';
    msg.textContent = "The two passwords don't match.";
    return;
  }
  $('#resetBtn').disabled = true;
  try {
    const r = await api('/reset', { method: 'POST', body: JSON.stringify({ token: resetToken, password: $('#newPw').value }) });
    resetToken = '';
    $('#newPw').value = $('#newPw2').value = '';
    showView('signin');
    $('#user').value = r.email;
    loginMessage('Password changed ✓ Sign in with your new password.', true);
    $('#pw').focus();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
  $('#resetBtn').disabled = false;
});

// Continue with Google (only when GOOGLE_CLIENT_ID is set on the server).
function renderGoogle() {
  if (!googleReady) return;
  const dark = getComputedStyle(document.documentElement).colorScheme === 'dark';
  $('#googleBtn').replaceChildren();
  google.accounts.id.renderButton($('#googleBtn'), {
    theme: dark ? 'filled_black' : 'outline',
    size: 'large',
    shape: 'pill',
    text: 'continue_with',
    width: Math.min(380, $('#googleBtn').clientWidth || 320),
  });
}
async function setupGoogle() {
  try {
    const { googleClientId } = await fetch('/api/admin/auth-config').then((r) => r.json());
    if (!googleClientId) return;
    await new Promise((ok, fail) => {
      const sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client';
      sc.async = true;
      sc.onload = ok;
      sc.onerror = fail;
      document.head.append(sc);
    });
    google.accounts.id.initialize({
      client_id: googleClientId,
      callback: async ({ credential }) => {
        try {
          await api('/google', { method: 'POST', body: JSON.stringify({ credential }) });
          loginMessage('');
          await start();
        } catch (err) {
          loginMessage(err.message);
        }
      },
    });
    googleReady = true;
    $('#googleWrap').classList.remove('hidden');
    renderGoogle();
  } catch { /* Google unreachable: email sign-in still works */ }
}

// Show/hide password toggle.
$('#pwToggle').addEventListener('click', () => {
  const pw = $('#pw');
  const show = pw.type === 'password';
  pw.type = show ? 'text' : 'password';
  $('#pwToggle').textContent = show ? 'Hide' : 'Show';
  $('#pwToggle').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  $('#pwToggle').setAttribute('aria-pressed', String(show));
  pw.focus();
});

// Email/password sign-in.
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginBtn');
  btn.disabled = true;
  try {
    await api('/login', { method: 'POST', body: JSON.stringify({ username: $('#user').value.trim(), password: $('#pw').value }) });
    $('#pw').value = '';
    loginMessage('');
    await start();
  } catch (err) {
    loginMessage(err.message);
  }
  btn.disabled = false;
});

// One-click demo sign-in.
$('#demoBtn').addEventListener('click', async () => {
  const btn = $('#demoBtn');
  btn.disabled = true;
  btn.textContent = 'Opening the demo…';
  try {
    await api('/demo-login', { method: 'POST', body: '{}' });
    try { localStorage.removeItem('ma-biz'); } catch {}
    await start();
  } catch (err) {
    loginMessage(err.message);
  }
  btn.disabled = false;
  btn.textContent = 'Try the demo';
});

// Sign out (desktop sidebar button and mobile setup button).
async function doLogout() {
  try { await api('/logout', { method: 'POST' }); } catch {}
  bizId = '';
  showLogin('Signed out.');
}
$('#logoutBtn').addEventListener('click', doLogout);
$('#logoutBtnMobile').addEventListener('click', doLogout);

// ---------- App startup, roles & navigation ----------
async function start() {
  try {
    const [me, status] = await Promise.all([api('/me'), api('/status')]);
    ME = me;
    STATUS = status;
    $('#weakPw').classList.toggle('hidden', !status.weakPassword);
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    // Update AI status chip on Home.
    const pill = $('#aiPill');
    pill.textContent = status.ai.enabled ? 'AI assistant on' : 'Offline mode';
    pill.title = status.ai.enabled ? status.ai.model : 'No AI key: simple built-in replies';
    pill.classList.toggle('on', status.ai.enabled);
    applyRole();
    await loadBusinesses();
    // Honour URL hash if it matches a valid screen, otherwise start on Home.
    const tab = location.hash.slice(1).replace(/[^a-z]/g, '');
    const validScreens = ['home', 'post', 'inbox', 'calendar', 'results', 'setup', 'accounts'];
    openScreen(validScreens.includes(tab) ? tab : 'home');
  } catch {
    showLogin($('#loginErr').textContent);
  }
}

// Show or hide controls based on role (admin, owner, demo) and paint the greeting.
function applyRole() {
  const admin = ME.role === 'admin', demo = ME.role === 'demo', owner = ME.role === 'owner';
  $('#bizSelect').classList.toggle('hidden', !admin);
  $('#mobileBizWrap').classList.toggle('hidden', !admin);
  $('#demoBanner').classList.toggle('hidden', !demo);
  $('#loginsCard').classList.toggle('hidden', !admin);
  $('#accountCard').classList.toggle('hidden', !owner);
  $('#newBizRow').classList.toggle('hidden', !admin);
  $('#bizFields').disabled = demo;
  $('#setupHint').textContent = demo
    ? 'This is what the assistant knows about the sample hotel. In your own account you edit it here, and the assistant updates instantly.'
    : "Everything the assistant knows about your business. It won't make up anything that isn't here.";
  if (owner) $('#meEmail').textContent = ME.email;
  // Friendly greeting with time-of-day icon.
  const h = new Date().getHours();
  const part = h < 12 ? 'Good morning ☀️' : h < 17 ? 'Good afternoon 🌤️' : 'Good evening 🌙';
  $('#hello').textContent = ME.name && owner ? `${part.split(' ')[0]} ${part.split(' ')[1]}, ${ME.name.split(' ')[0]} ${part.split(' ')[2]}` : part;
}

// Switch between the 5 main screens (plus Business setup).
function openScreen(name) {
  currentScreen = name;
  $$('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
  $$('[data-screen]').forEach((b) => b.classList.toggle('active', b.dataset.screen === name));
  // Refresh dynamic screens when opened.
  if (name === 'results') loadResults().catch(() => {});
  if (name === 'calendar') renderCalendar();
  if (name === 'home') paintHome();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// Wire all desktop sidebar, mobile bottom bar, and mobile gear nav buttons.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-screen]');
  if (btn) openScreen(btn.dataset.screen);
});

// Switch sub-views inside Post (New post | Week planner).
function openPostSub(sub) {
  $$('[data-post-sub]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.postSub === sub)));
  $('#postSubComposer').classList.toggle('hidden', sub !== 'composer');
  $('#postSubPlanner').classList.toggle('hidden', sub !== 'planner');
}
$$('[data-post-sub]').forEach((b) => b.addEventListener('click', () => openPostSub(b.dataset.postSub)));

// Switch sub-views inside Inbox (Comments | DMs | Keyword rules).
function openInboxSub(sub) {
  $$('[data-inbox-sub]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.inboxSub === sub)));
  $('#inboxSubComments').classList.toggle('hidden', sub !== 'comments');
  $('#inboxSubDms').classList.toggle('hidden', sub !== 'dms');
  $('#inboxSubRules').classList.toggle('hidden', sub !== 'rules');
}
$$('[data-inbox-sub]').forEach((b) => b.addEventListener('click', () => openInboxSub(b.dataset.inboxSub)));

// Load businesses for the signed-in user and populate desktop + mobile dropdowns.
async function loadBusinesses(selectId) {
  const list = await api('/businesses');
  const fill = (sel) => sel.replaceChildren(...list.map((b) => {
    const o = el('option', b.demo ? `${b.name} (demo)` : b.name);
    o.value = b.id;
    return o;
  }));
  fill($('#bizSelect'));
  fill($('#bizSelectMobile'));
  let saved = '';
  try { saved = localStorage.getItem('ma-biz') || ''; } catch {}
  const has = (id) => list.some((b) => b.id === id);
  bizId = [selectId, bizId, saved].find((id) => id && has(id)) || list[0]?.id || '';
  $('#bizSelect').value = bizId;
  $('#bizSelectMobile').value = bizId;
  $('#bizTitle').textContent = list.find((b) => b.id === bizId)?.name || 'No business yet';
  await refresh();
}

// Keep desktop and mobile business dropdowns synced when the admin switches business.
function onBizChange(e) {
  bizId = e.target.value;
  $('#bizSelect').value = bizId;
  $('#bizSelectMobile').value = bizId;
  try { localStorage.setItem('ma-biz', bizId); } catch {}
  $('#bizTitle').textContent = e.target.selectedOptions[0]?.textContent.replace(/ \(demo\)$/, '') || '';
  refresh();
}
$('#bizSelect').addEventListener('change', onBizChange);
$('#bizSelectMobile').addEventListener('change', onBizChange);

// Demo "Start over" button.
$('#demoResetBtn').addEventListener('click', async () => {
  const btn = $('#demoResetBtn');
  btn.disabled = true;
  $('#demoResetMsg').textContent = 'Resetting…';
  try {
    await api('/demo/reset', { method: 'POST' });
    await refresh();
    openScreen('home');
    $('#demoResetMsg').textContent = 'Back to the start.';
  } catch (err) {
    $('#demoResetMsg').textContent = err.message;
  } finally {
    btn.disabled = false;
    setTimeout(() => { $('#demoResetMsg').textContent = ''; }, 4000);
  }
});

// Load all Ori Post data for the active business in parallel.
async function refresh() {
  if (!bizId) return;
  await Promise.all([
    loadConnections(),
    loadPublish(),
    loadPlans(),
    loadComments(),
    loadConvos(),
    loadResults(),
    loadSetup(),
    loadLogins(),
  ]);
  closePlan();
  paintBadges();
  paintHome();
  renderCalendar();
}

// Update coral unread badges across sidebar, bottom bar, and sub-tabs.
function paintBadges() {
  const waitingComments = COMMENTS.filter((c) => c.status === 'review' || c.status === 'failed').length;
  const waitingPlans = PLANS.reduce((n, p) => n + (p.counts.review || 0), 0);
  const setBadge = (key, n) => {
    $$(`[data-badge="${key}"]`).forEach((b) => {
      b.textContent = String(n);
      b.classList.toggle('hidden', !n);
    });
  };
  setBadge('inbox', waitingComments);
  setBadge('comments', waitingComments);
  setBadge('post', waitingPlans);
  setBadge('planner', waitingPlans);
}

// ---------- SCREEN 1: HOME ----------
// Helper to build one tappable Home to-do card.
function makeTodoCard({ icon, parts, action, onClick }) {
  const btn = el('button', null, `todo-card stagger${action ? ' action' : ''}`);
  btn.type = 'button';
  const main = el('span', null, 'todo-main');
  main.append(el('span', icon, 'todo-ico'));
  const text = el('span');
  for (const part of parts) {
    if (typeof part === 'string') text.append(document.createTextNode(part));
    else text.append(el('b', part.bold));
  }
  main.append(text);
  btn.append(main, el('span', '→', 'todo-arrow'));
  btn.addEventListener('click', onClick);
  return btn;
}

// Describe a scheduled post's date calmly, e.g. "today at 6:00 pm" or "tomorrow at 6:00 pm".
function friendlySchedule(iso) {
  const d = new Date(iso);
  const now = new Date();
  const todayStr = dateKey(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const dStr = dateKey(d);
  if (dStr === todayStr) return `today at ${fmtTime(d)}`;
  if (dStr === dateKey(tomorrow)) return `tomorrow at ${fmtTime(d)}`;
  return `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} at ${fmtTime(d)}`;
}

// Paint today's calm to-do cards on Home.
function paintHome() {
  const box = $('#homeTodos');
  const cards = [];
  const waitingComments = COMMENTS.filter((c) => c.status === 'review' || c.status === 'failed').length;
  const waitingPlans = PLANS.reduce((n, p) => n + (p.counts.review || 0), 0);

  // 1. Coral action card ONLY when something needs the owner's reply or review.
  if (waitingComments > 0) {
    cards.push(makeTodoCard({
      icon: '💬',
      action: true,
      parts: [{ bold: `${waitingComments} ${waitingComments === 1 ? 'comment' : 'comments'}` }, waitingComments === 1 ? ' needs a reply' : ' need a reply'],
      onClick: () => { openScreen('inbox'); openInboxSub('comments'); },
    }));
  }
  if (waitingPlans > 0) {
    cards.push(makeTodoCard({
      icon: '📝',
      action: true,
      parts: [{ bold: `${waitingPlans} planned ${waitingPlans === 1 ? 'post' : 'posts'}` }, ' waiting for your review'],
      onClick: () => { openScreen('post'); openPostSub('planner'); },
    }));
  }
  if (!waitingComments && !waitingPlans) {
    cards.push(makeTodoCard({
      icon: '✨',
      action: false,
      parts: [{ bold: 'All caught up' }, ' — nothing waiting on you right now'],
      onClick: () => { openScreen('inbox'); openInboxSub('comments'); },
    }));
  }

  // 2. Next scheduled post card (soft blue tint).
  const upcoming = PUBLISHES
    .filter((p) => p.status === 'scheduled' && p.scheduledAt)
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  if (upcoming.length) {
    const next = upcoming[0];
    cards.push(makeTodoCard({
      icon: '🗓️',
      action: false,
      parts: ['Next post ', { bold: friendlySchedule(next.scheduledAt) }],
      onClick: () => {
        selectedDayKey = dateKey(new Date(next.scheduledAt));
        calCursor = new Date(next.scheduledAt);
        openScreen('calendar');
      },
    }));
  } else {
    cards.push(makeTodoCard({
      icon: '🗓️',
      action: false,
      parts: ['No post scheduled yet · ', { bold: 'Tap to plan your calendar' }],
      onClick: () => openScreen('calendar'),
    }));
  }

  // 3. Monthly summary + hours saved card (soft blue tint).
  const postsMonth = RESULTS_30?.posts?.platformPosts ?? 0;
  const hrs = RESULTS_30?.hoursSaved ?? 0;
  cards.push(makeTodoCard({
    icon: '✅',
    action: false,
    parts: [{ bold: `${postsMonth} ${postsMonth === 1 ? 'post' : 'posts'}` }, ` this month · ${hrs} ${hrs === 1 ? 'hr' : 'hrs'} saved`],
    onClick: () => openScreen('results'),
  }));

  box.replaceChildren(...cards);

  // Live / test mode note at the bottom of Home.
  const live = Object.keys(STATUS?.socialPlatforms || {}).filter(isLivePlat).map((k) => STATUS.socialPlatforms[k].label);
  const modeBox = $('#homeModeBanner');
  if (live.length) {
    modeBox.className = 'banner live stagger';
    modeBox.textContent = `Live posting on ${live.join(' and ')}. Other platforms stay in test mode.`;
  } else {
    modeBox.className = 'banner info stagger';
    modeBox.textContent = 'Test mode is active: you can try posting, scheduling, comments and AI captions safely without sending anything live.';
  }
}

// Big "＋ New post" button on Home jumps straight to the composer.
$('#homeNewPost').addEventListener('click', () => {
  openScreen('post');
  openPostSub('composer');
  $('#nCaption').focus();
});

// ---------- SCREEN 2: POST (Composer + Sent/Scheduled + Week planner) ----------
let nMedia = null;
let nPreviewUrl = '';

const isLivePlat = (key) => Boolean(CONNECTIONS?.[key]?.connected) || (STATUS?.socialLive?.businessId === bizId && STATUS.socialLive.platforms.includes(key));
const tickedPlatforms = () => $$('#nPlatforms input:checked').map((b) => b.value);

// Draw platform checkboxes once per business.
function drawPlatforms() {
  const plats = STATUS?.socialPlatforms || {};
  const wrap = $('#nPlatforms');
  if (wrap.children.length && wrap.dataset.biz === bizId) return;
  wrap.dataset.biz = bizId;
  wrap.replaceChildren(...Object.entries(plats).map(([key, p]) => {
    const lab = el('label', null, 'plat-pill');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = key;
    box.checked = key === 'facebook' || key === 'instagram';
    box.addEventListener('change', checkComposer);
    const text = el('span', `${p.label}${isLivePlat(key) ? ' · Live' : ' (test)'}`);
    if (p.note) text.append(el('small', p.note));
    lab.append(box, text);
    return lab;
  }));
}

// Validate caption, media, and platform rules live.
function checkComposer() {
  const plats = STATUS?.socialPlatforms || {};
  const caption = $('#nCaption').value.trim();
  const chosen = tickedPlatforms();
  const problems = [];
  for (const key of chosen) {
    const p = plats[key];
    if (!p) continue;
    const needsMedia = key !== 'facebook';
    const videoOnly = key === 'tiktok' || key === 'youtube';
    if (needsMedia && !nMedia) problems.push(`${p.label} needs a ${videoOnly ? 'video' : 'photo or video'}.`);
    else if (videoOnly && nMedia && nMedia.kind !== 'video') problems.push(`${p.label} only accepts videos, not photos.`);
    if (caption.length > p.maxCaption) problems.push(`Caption is too long for ${p.label} (max ${p.maxCaption}).`);
  }
  if (chosen.includes('youtube') && caption.split('\n')[0].length > 100) {
    problems.push('For YouTube, keep the first line (the title) under 100 characters.');
  }
  if (!chosen.length) problems.push('Tick at least one platform.');
  if (!caption && !nMedia) problems.push('Write a caption or add a photo or video.');
  $('#nProblems').replaceChildren(...problems.map((t) => el('li', t)));
  const later = $('input[name="nWhen"]:checked').value === 'later';
  $('#nSend').textContent = `${later ? 'Schedule for' : 'Send to'} ${chosen.length} ${chosen.length === 1 ? 'platform' : 'platforms'}`;
  $('#nSend').disabled = problems.length > 0;
}

// Photo or video picker with instant local preview and raw upload.
$('#nFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const box = $('#nPreview'), msg = $('#nMsg');
  nMedia = null;
  if (nPreviewUrl) URL.revokeObjectURL(nPreviewUrl);
  nPreviewUrl = '';
  msg.textContent = '';
  box.replaceChildren();
  box.classList.add('hidden');
  if (!file) { checkComposer(); return; }
  nPreviewUrl = URL.createObjectURL(file);
  const media = file.type.startsWith('video/')
    ? Object.assign(document.createElement('video'), { controls: true, muted: true })
    : document.createElement('img');
  media.src = nPreviewUrl;
  media.alt = 'Preview of your upload';
  const note = el('div', `Uploading ${file.name}…`, 'muted');
  box.append(media, note);
  box.classList.remove('hidden');
  try {
    const res = await fetch(`/api/admin/businesses/${bizId}/social/media`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name).slice(0, 200),
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || (res.status === 413 ? 'That file is too big.' : `Upload failed (${res.status}).`));
    nMedia = data;
    note.textContent = `${data.kind === 'video' ? 'Video' : 'Photo'} ready (${(data.size / 1024 / 1024).toFixed(1)} MB).`;
  } catch (err) {
    note.textContent = '';
    msg.className = 'msg err';
    msg.textContent = err.message;
    e.target.value = '';
    box.classList.add('hidden');
  }
  checkComposer();
});

$('#nCaption').addEventListener('input', checkComposer);
$$('input[name="nWhen"]').forEach((r) => r.addEventListener('change', () => {
  const later = $('input[name="nWhen"]:checked').value === 'later';
  $('#nAt').classList.toggle('hidden', !later);
  if (later && !$('#nAt').value) {
    const d = new Date(Date.now() + 3600_000 - new Date().getTimezoneOffset() * 60_000);
    $('#nAt').value = d.toISOString().slice(0, 16);
  }
  checkComposer();
}));

// "Write with AI" caption generator.
$('#nAi').addEventListener('click', async () => {
  const btn = $('#nAi');
  btn.disabled = true;
  btn.textContent = 'Writing…';
  try {
    const r = await api(`/businesses/${bizId}/social/caption`, { method: 'POST', body: JSON.stringify({ idea: $('#nIdea').value }) });
    $('#nCaption').value = `${r.caption}\n\n${r.hashtags.join(' ')}`.trim();
    checkComposer();
  } catch (err) {
    $('#nMsg').className = 'msg err';
    $('#nMsg').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Write with AI';
  }
});

// Send or schedule the post.
$('#nSend').addEventListener('click', async () => {
  const btn = $('#nSend'), msg = $('#nMsg');
  const later = $('input[name="nWhen"]:checked').value === 'later';
  btn.disabled = true;
  msg.textContent = '';
  $('#nBusy').textContent = later ? 'Scheduling…' : 'Sending…';
  try {
    const body = {
      caption: $('#nCaption').value,
      mediaId: nMedia?.id || null,
      platforms: tickedPlatforms(),
      scheduledAt: later ? new Date($('#nAt').value).toISOString() : null,
    };
    const r = await api(`/businesses/${bizId}/social/publish`, { method: 'POST', body: JSON.stringify(body) });
    const names = r.platforms.map((k) => STATUS.socialPlatforms[k].label).join(', ');
    msg.className = r.status === 'failed' || r.status === 'partly' ? 'msg err' : 'msg ok';
    const outcome = r.platforms.map((k) => `${STATUS.socialPlatforms[k].label}: ${r.results[k]?.status === 'posted' ? 'posted' : r.results[k]?.status === 'failed' ? `failed (${r.results[k].note})` : 'test, not posted'}`).join(' · ');
    msg.textContent = r.status === 'scheduled' ? `Scheduled for ${fmt(r.scheduledAt)} to ${names}.` : outcome;
    // Reset composer fields after success.
    $('#nCaption').value = '';
    $('#nIdea').value = '';
    $('#nFile').value = '';
    nMedia = null;
    if (nPreviewUrl) URL.revokeObjectURL(nPreviewUrl);
    nPreviewUrl = '';
    $('#nPreview').replaceChildren();
    $('#nPreview').classList.add('hidden');
    await Promise.all([loadPublish(), loadResults()]);
    paintHome();
    renderCalendar();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  } finally {
    $('#nBusy').textContent = '';
    checkComposer();
  }
});

// Status chips for published / scheduled posts.
const PUB_LABELS = {
  scheduled: ['Scheduled', 'review'],
  sending: ['Sending…', 'sending'],
  done: ['Sent', 'done'],
  partly: ['Partly sent', 'failed'],
  failed: ['Failed', 'failed'],
  cancelled: ['Cancelled', 'skipped'],
};
const RESULT_LABELS = { test: ['test', 'approved'], posted: ['posted', 'done'], failed: ['failed', 'failed'] };

// Build one post row (reused in Sent & scheduled list and Calendar day detail).
function publishRow(r) {
  const row = el('div', null, 'list-row');
  const [label, cls] = PUB_LABELS[r.status] || [r.status, ''];
  const top = el('div', null, 'chips');
  top.append(
    el('span', label, `chip ${cls}`),
    el('span', r.status === 'scheduled' ? `for ${fmt(r.scheduledAt)}` : fmt(r.sentAt || r.createdAt), 'muted')
  );
  if (r.media) top.append(el('span', `${r.media.kind === 'video' ? '🎬' : '🖼️'} ${r.media.name}`, 'muted'));
  const cap = el('div', r.caption.length > 220 ? `${r.caption.slice(0, 220)}…` : r.caption, 'cap');
  const plats = el('div', null, 'chips');
  for (const k of r.platforms) {
    const res = r.results[k];
    const [rl, rc] = res ? RESULT_LABELS[res.status] || [res.status, ''] : ['waiting', 'review'];
    const chipText = `${STATUS?.socialPlatforms?.[k]?.label || k}: ${rl}`;
    // Only link verified https Facebook, Instagram, YouTube, or TikTok URLs.
    if (res?.url && /^https:\/\/(www\.)?(facebook|instagram|youtube|tiktok)\.com\//.test(res.url)) {
      const a = el('a', `${chipText} ↗`, `chip ${rc}`);
      a.href = res.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      plats.append(a);
    } else {
      const c = el('span', chipText, `chip ${rc}`);
      if (res?.status === 'failed' && res.note) c.title = res.note;
      plats.append(c);
    }
  }
  row.append(top, cap, plats);
  if (r.status === 'scheduled') {
    const cancel = el('button', 'Cancel post', 'btn secondary small');
    cancel.type = 'button';
    cancel.style.marginTop = '10px';
    cancel.addEventListener('click', async () => {
      if (!confirm('Cancel this scheduled post?')) return;
      try {
        await api(`/social/publish/${r.id}/cancel`, { method: 'POST', body: '{}' });
        await loadPublish();
        paintHome();
        renderCalendar();
      } catch (err) {
        alert(err.message);
      }
    });
    row.append(cancel);
  }
  return row;
}

// Load all published & scheduled posts for this business.
async function loadPublish() {
  drawPlatforms();
  checkComposer();
  const live = Object.keys(STATUS?.socialPlatforms || {}).filter(isLivePlat).map((k) => STATUS.socialPlatforms[k].label);
  if (live.length) {
    $('#socialBanner').className = 'banner live';
    $('#socialBanner').textContent = `Live: posts to ${live.join(' and ')} go out for real. Other platforms stay in test mode.`;
  } else {
    $('#socialBanner').className = 'banner test';
    $('#socialBanner').textContent = 'Test mode: nothing is posted to any platform yet. You can try everything; real posting starts once your Facebook and Instagram are connected.';
  }
  PUBLISHES = await api(`/businesses/${bizId}/social/publish`);
  const box = $('#pubList');
  if (!PUBLISHES.length) {
    box.replaceChildren(el('div', 'Nothing sent yet. Your posts will appear here.', 'empty'));
    return;
  }
  box.replaceChildren(...PUBLISHES.map(publishRow));
}

// Poll every 30s while Post or Calendar is visible so scheduled posts flip to Sent.
setInterval(() => {
  if (bizId && (currentScreen === 'post' || currentScreen === 'calendar') && !document.hidden) {
    loadPublish().then(() => { paintHome(); renderCalendar(); }).catch(() => {});
  }
}, 30_000);

// ---------- Week planner ----------
let openPlanId = null;

function countChips(c) {
  const wrap = el('div', null, 'chips');
  if (c.review) wrap.append(el('span', `${c.review} to review`, 'chip review'));
  if (c.approved) wrap.append(el('span', `${c.approved} approved`, 'chip approved'));
  if (c.skipped) wrap.append(el('span', `${c.skipped} skipped`, 'chip skipped'));
  return wrap;
}

async function loadPlans() {
  PLANS = await api(`/businesses/${bizId}/social/plans`);
  const box = $('#plans');
  if (!PLANS.length) {
    box.replaceChildren(el('div', 'No week plans yet. Tap "Plan my week" above.', 'empty'));
    return;
  }
  box.replaceChildren(...PLANS.map((p) => {
    const row = el('div', null, 'plan-row');
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    const left = el('div');
    left.append(el('b', `Week of ${dayLabel(p.weekStart)}`), el('div', `${p.focus ? `Focus: ${p.focus}. ` : ''}Planned ${fmt(p.createdAt)}`, 'muted'));
    row.append(left, countChips(p.counts));
    row.addEventListener('click', () => openPlan(p.id));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPlan(p.id); } });
    return row;
  }));
}

function closePlan() {
  openPlanId = null;
  $('#planDetail').classList.add('hidden');
  $('#planList').classList.remove('hidden');
}
$('#pBack').addEventListener('click', async () => { closePlan(); await loadPlans(); paintBadges(); paintHome(); });

$('#pCreate').addEventListener('click', async () => {
  const btn = $('#pCreate'), msg = $('#pMsg'), busy = $('#pBusy');
  btn.disabled = true;
  msg.textContent = '';
  busy.textContent = 'Writing your week… this can take up to a minute.';
  try {
    const plan = await api(`/businesses/${bizId}/social/plans`, { method: 'POST', body: JSON.stringify({ focus: $('#pFocus').value }) });
    $('#pFocus').value = '';
    await loadPlans();
    paintBadges();
    paintHome();
    openPlan(plan.id);
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    busy.textContent = '';
  }
});

async function openPlan(id) {
  openPlanId = id;
  $('#planList').classList.add('hidden');
  $('#planDetail').classList.remove('hidden');
  $('#pDetailMsg').textContent = '';
  await renderPlan();
}

async function renderPlan() {
  if (!openPlanId) return;
  const plan = await api(`/social/plans/${openPlanId}`);
  $('#pTitle').textContent = `Week of ${dayLabel(plan.weekStart)}`;
  $('#pFocusLine').textContent = `${plan.focus ? `Focus: ${plan.focus}. ` : ''}${plan.mode === 'ai' ? 'Written by AI' : 'Written from your profile (AI is off)'}.`;
  $('#pCounts').replaceChildren(countChips(plan.counts));
  $('#pApproveAll').disabled = !plan.counts.review;
  $('#pPosts').replaceChildren(...plan.posts.map(postCard));
}

function postCard(post) {
  const card = el('div', null, `item-card ${post.status === 'review' ? 'needs-action' : post.status}`);
  const head = el('div', null, 'item-head');
  head.append(el('b', dayLabel(post.date)), el('span', post.theme, 'chip'), el('span', post.status === 'review' ? 'to review' : post.status, `chip ${post.status}`));
  const uid = `p${post.id.slice(0, 8)}`;
  const lab = (text, forId) => { const l = el('label', text); l.htmlFor = forId; return l; };
  const caption = document.createElement('textarea');
  caption.id = `${uid}c`;
  caption.value = post.caption;
  caption.maxLength = 2200;
  const chars = el('div', '', 'chars');
  const count = () => { chars.textContent = `${caption.value.length} / 2200`; };
  caption.addEventListener('input', count);
  count();
  const time = document.createElement('input');
  time.type = 'time';
  time.id = `${uid}t`;
  time.value = post.time;
  const tags = document.createElement('input');
  tags.id = `${uid}h`;
  tags.value = post.hashtags.join(' ');
  const meta = el('div', null, 'item-meta');
  const tWrap = el('div'); tWrap.append(lab('Time', time.id), time);
  const hWrap = el('div'); hWrap.append(lab('Hashtags', tags.id), tags);
  meta.append(tWrap, hWrap);
  const photo = document.createElement('input');
  photo.id = `${uid}p`;
  photo.value = post.photoIdea;
  photo.maxLength = 300;
  const actions = el('div', null, 'row');
  const act = (text, status, cls = 'btn secondary small') => {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api(`/social/posts/${post.id}`, { method: 'PATCH', body: JSON.stringify({ caption: caption.value, hashtags: tags.value, time: time.value, photoIdea: photo.value, status }) });
        await renderPlan();
        await loadPlans();
        paintBadges();
        paintHome();
      } catch (err) {
        b.disabled = false;
        alert(err.message);
      }
    });
    return b;
  };
  if (post.status !== 'approved') actions.append(act('Approve', 'approved', 'btn small'));
  if (post.status !== 'skipped') actions.append(act('Skip', 'skipped'));
  actions.append(act('Save edits', undefined));
  const use = el('button', 'Use in New post', 'btn secondary small');
  use.type = 'button';
  use.addEventListener('click', () => {
    $('#nCaption').value = `${caption.value.trim()}\n\n${tags.value.trim()}`.trim();
    $('#nIdea').value = photo.value;
    checkComposer();
    closePlan();
    openPostSub('composer');
    $('#composer').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    $('#nCaption').focus({ preventScroll: true });
  });
  actions.append(use);
  card.append(head, lab('Caption', caption.id), caption, chars, meta, lab('Photo to use', photo.id), photo);
  if (post.warning) card.append(el('div', `⚠️ ${post.warning}`, 'warn'));
  card.append(actions);
  return card;
}

$('#pApproveAll').addEventListener('click', async () => {
  await api(`/social/plans/${openPlanId}/approve-all`, { method: 'POST' });
  await renderPlan();
  await loadPlans();
  paintBadges();
  paintHome();
});

$('#pDelete').addEventListener('click', async () => {
  if (!confirm('Delete this week plan and all 7 posts?')) return;
  await api(`/social/plans/${openPlanId}`, { method: 'DELETE' });
  closePlan();
  await loadPlans();
  paintBadges();
  paintHome();
});

// ---------- SCREEN 3: INBOX (Comments + DMs + Keyword rules) ----------
const COMMENT_LABELS = {
  review: ['needs reply', 'review'],
  replied: ['replied', 'done'],
  auto: ['auto-replied', 'done'],
  skipped: ['skipped', 'skipped'],
  spam: ['spam', 'skipped'],
  failed: ['failed', 'failed'],
  new: ['working…', 'sending'],
};
const sentWord = (r) => (r.status === 'sent' ? 'Sent' : r.status === 'failed' ? `Failed (${r.note || 'error'})` : 'Test, not sent');

function commentCard(c) {
  const waiting = c.status === 'review' || c.status === 'failed';
  const card = el('div', null, `item-card ${waiting ? 'needs-action' : c.status === 'skipped' || c.status === 'spam' ? 'skipped' : 'approved'}`);
  const head = el('div', null, 'item-head');
  const [label, cls] = COMMENT_LABELS[c.status] || [c.status, ''];
  head.append(
    el('b', `${c.platform === 'facebook' ? '🔵 Facebook' : '📸 Instagram'} · ${c.name || 'Someone'}`),
    el('span', label, `chip ${cls}`),
    el('span', ago(c.createdAt), 'muted')
  );
  if (c.rule) head.append(el('span', `rule: ${c.rule}`, 'chip'));
  card.append(head, el('div', c.text, 'said-box'));

  if (c.status === 'review' || c.status === 'failed' || c.status === 'spam') {
    const box = document.createElement('textarea');
    box.style.minHeight = '90px';
    box.maxLength = 1000;
    box.value = c.draft || '';
    box.setAttribute('aria-label', `Reply to ${c.name || 'this comment'}`);
    card.append(box);
    for (const w of c.warnings || []) card.append(el('div', `⚠️ ${w}`, 'warn'));
    if (c.status === 'failed' && c.reply?.note) card.append(el('div', `⚠️ ${c.reply.note}`, 'warn'));
    const row = el('div', null, 'row');
    const send = el('button', 'Send reply', 'btn small');
    const again = el('button', 'New suggestion', 'btn secondary small');
    const skip = el('button', 'Skip', 'btn secondary small');
    send.type = again.type = skip.type = 'button';
    const msg = el('span', '', 'msg');
    const act = (fn) => async () => {
      [send, again, skip].forEach((b) => { b.disabled = true; });
      try {
        await fn();
        await loadComments();
        paintBadges();
        paintHome();
      } catch (err) {
        msg.className = 'msg err';
        msg.textContent = err.message;
        [send, again, skip].forEach((b) => { b.disabled = false; });
      }
    };
    send.addEventListener('click', act(() => api(`/social/comments/${c.id}/approve`, { method: 'POST', body: JSON.stringify({ text: box.value }) })));
    again.addEventListener('click', act(() => api(`/social/comments/${c.id}/redraft`, { method: 'POST', body: '{}' })));
    skip.addEventListener('click', act(() => api(`/social/comments/${c.id}/skip`, { method: 'POST', body: '{}' })));
    row.append(send, again, skip, msg);
    card.append(row);
  }
  if (c.reply && c.status !== 'failed') card.append(el('div', `💬 Public reply (${sentWord(c.reply)}): ${c.reply.text}`, 'sent-quote'));
  if (c.dm) card.append(el('div', `📩 DM (${sentWord(c.dm)}): ${c.dm.text}`, 'sent-quote'));
  return card;
}

async function loadComments() {
  if (!bizId) return;
  const { comments, rules } = await api(`/businesses/${bizId}/social/comments`);
  COMMENTS = comments;
  const live = ['facebook', 'instagram'].filter(isLivePlat);
  const banner = $('#commentsBanner');
  if (live.length) {
    banner.className = 'banner live';
    banner.textContent = `Live on ${live.map((k) => STATUS.socialPlatforms[k].label).join(' and ')}: replies and DMs really go out. "Try a comment" is always just a test.`;
  } else {
    banner.className = 'banner test';
    banner.textContent = 'Test mode: replies and DMs are recorded here, not sent. Try a comment below to see what happens.';
  }
  const shown = $('#cAll').checked ? comments : comments.filter((c) => c.status === 'review' || c.status === 'failed');
  $('#cList').replaceChildren(...(shown.length
    ? shown.map(commentCard)
    : [el('div', $('#cAll').checked ? 'No comments yet.' : 'All caught up: no comments waiting. Tick "Show all" to see answered ones.', 'empty')]));

  $('#rList').replaceChildren(...(rules.length ? rules.map((r) => {
    const row = el('div', null, 'list-row');
    const top = el('div', null, 'chips');
    const del = el('button', 'Delete', 'btn danger small');
    del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm(`Delete the ${r.keyword} rule?`)) return;
      try {
        await api(`/social/rules/${r.id}`, { method: 'DELETE' });
        await loadComments();
      } catch (err) {
        alert(err.message);
      }
    });
    top.append(el('b', r.keyword), el('span', `used ${r.uses || 0}×`, 'muted'), del);
    row.append(top, el('div', `💬 ${r.replies.join('  ·  ')}`, 'muted'), el('div', `📩 ${r.dm}`, 'muted'));
    return row;
  }) : [el('div', 'No keyword rules yet. Add one below (for example PRICE).', 'empty')]));
}

$('#cAll').addEventListener('change', () => loadComments().catch(() => {}));

$('#tSend').addEventListener('click', async () => {
  const btn = $('#tSend'), msg = $('#tMsg');
  btn.disabled = true;
  msg.className = 'msg';
  msg.textContent = 'Working…';
  try {
    const c = await api(`/businesses/${bizId}/social/comments/try`, {
      method: 'POST',
      body: JSON.stringify({ platform: $('#tPlatform').value, name: $('#tName').value, text: $('#tText').value }),
    });
    msg.className = 'msg ok';
    msg.textContent = c.rule ? `Keyword ${c.rule}: public reply and DM sent (test).` : c.status === 'spam' ? 'The AI marked it as spam: no reply.' : 'The AI suggested a reply: see it above.';
    $('#tText').value = '';
    $('#cAll').checked = true;
    await loadComments();
    paintBadges();
    paintHome();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#rAdd').addEventListener('click', async () => {
  const msg = $('#rMsg');
  try {
    await api(`/businesses/${bizId}/social/rules`, {
      method: 'POST',
      body: JSON.stringify({ keyword: $('#rKeyword').value, replies: $('#rReplies').value.split('\n'), dm: $('#rDm').value }),
    });
    $('#rKeyword').value = '';
    $('#rReplies').value = '';
    $('#rDm').value = '';
    msg.className = 'msg ok';
    msg.textContent = 'Rule added.';
    await loadComments();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

// DMs list inside Inbox.
async function loadConvos() {
  const convos = await api(`/businesses/${bizId}/conversations`);
  const box = $('#convos');
  if (!convos.length) {
    box.replaceChildren(el('div', 'No DMs yet. They appear here when someone messages your assistant.', 'empty'));
    return;
  }
  box.replaceChildren(...convos.map((c) => {
    const d = el('details', null, 'convo');
    const s = el('summary');
    const first = c.messages.find((m) => m.role === 'user')?.content || '';
    const ch = { whatsapp: '🟢 WhatsApp', instagram: '📸 Instagram', messenger: '🔵 Messenger' }[c.channel] || '💬 Website';
    s.append(el('b', first.slice(0, 80) || '(empty)'), el('span', `${ch} · ${c.messages.length} messages · ${fmt(c.updatedAt)}`, 'muted'));
    const lines = el('div', null, 'convo-lines');
    for (const m of c.messages) lines.append(el('div', m.content, `dm-bubble ${m.role}`));
    d.append(s, lines);
    return d;
  }));
}

// ---------- SCREEN 4: CALENDAR (NEW Week / Month view) ----------
let calMode = 'month';
let calCursor = new Date();
let selectedDayKey = dateKey(new Date());

// Group non-cancelled posts from social_publish by local YYYY-MM-DD date.
function postsByDate() {
  const map = new Map();
  for (const p of PUBLISHES) {
    if (p.status === 'cancelled') continue;
    const raw = p.status === 'scheduled' && p.scheduledAt ? p.scheduledAt : (p.sentAt || p.createdAt);
    if (!raw) continue;
    const key = dateKey(new Date(raw));
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ post: p, at: new Date(raw) });
  }
  for (const list of map.values()) list.sort((a, b) => a.at - b.at);
  return map;
}

// Return the Monday of the week containing `d`.
function startOfWeek(d) {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (out.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  out.setDate(out.getDate() - offset);
  return out;
}

// Draw the Month or Week calendar grid and selected-day detail panel.
function renderCalendar() {
  const grid = $('#calGrid');
  grid.classList.toggle('week-mode', calMode === 'week');
  const byDate = postsByDate();
  const todayStr = dateKey(new Date());
  const days = [];

  if (calMode === 'month') {
    const first = new Date(calCursor.getFullYear(), calCursor.getMonth(), 1);
    const start = startOfWeek(first);
    $('#calTitle').textContent = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
    // Always render 6 full weeks (42 cells) or 5 weeks (35 cells) cleanly.
    const last = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 0);
    const totalDays = Math.ceil(((first.getDay() + 6) % 7 + last.getDate()) / 7) * 7;
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      days.push({ date: d, otherMonth: d.getMonth() !== calCursor.getMonth() });
    }
  } else {
    const start = startOfWeek(calCursor);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const sFmt = start.toLocaleDateString([], { day: 'numeric', month: 'short' });
    const eFmt = end.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
    $('#calTitle').textContent = `${sFmt} – ${eFmt}`;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      days.push({ date: d, otherMonth: false });
    }
  }

  // Render each clickable day cell.
  grid.replaceChildren(...days.map(({ date, otherMonth }) => {
    const key = dateKey(date);
    const items = byDate.get(key) || [];
    const btn = el('button', null, `cal-day${otherMonth ? ' other-month' : ''}${key === todayStr ? ' today' : ''}${key === selectedDayKey ? ' selected' : ''}`);
    btn.type = 'button';
    btn.setAttribute('aria-label', `${dayLabel(key)}, ${items.length} ${items.length === 1 ? 'post' : 'posts'}`);
    btn.append(el('span', String(date.getDate()), 'cal-num'));

    if (items.length) {
      // Desktop text pills (up to 2 visible + "+N more").
      const evs = el('div', null, 'cal-events');
      items.slice(0, calMode === 'week' ? 4 : 2).forEach(({ post, at }) => {
        const cls = post.status === 'scheduled' ? 'scheduled' : (post.status === 'failed' || post.status === 'partly') ? 'failed' : 'done';
        const snippet = post.caption ? post.caption.split('\n')[0].slice(0, 18) : 'Post';
        evs.append(el('span', `${fmtTime(at)} ${snippet}`, `cal-pill ${cls}`));
      });
      if (items.length > (calMode === 'week' ? 4 : 2)) {
        evs.append(el('span', `+${items.length - (calMode === 'week' ? 4 : 2)} more`, 'cal-pill'));
      }
      // Mobile compact dots (up to 4).
      const dots = el('div', null, 'cal-dots');
      items.slice(0, 4).forEach(({ post }) => {
        const cls = post.status === 'scheduled' ? '' : (post.status === 'failed' || post.status === 'partly') ? 'failed' : 'done';
        dots.append(el('span', null, `cal-dot ${cls}`));
      });
      btn.append(evs, dots);
    }

    btn.addEventListener('click', () => {
      selectedDayKey = key;
      renderCalendar();
    });
    return btn;
  }));

  renderCalendarDay(byDate);
}

// Render the selected day's posts and update the "Create post for this day" CTA.
function renderCalendarDay(byDate) {
  const items = byDate.get(selectedDayKey) || [];
  $('#calDayTitle').textContent = dayLabel(selectedDayKey);
  $('#calDaySub').textContent = items.length
    ? `${items.length} ${items.length === 1 ? 'post' : 'posts'} on this day.`
    : 'No posts on this day yet.';
  $('#calDayCreate').textContent = `＋ Create post for ${new Date(`${selectedDayKey}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
  const box = $('#calDayPosts');
  if (!items.length) {
    box.replaceChildren(el('div', 'Tap "Create post" above to schedule something for this day.', 'empty'));
  } else {
    box.replaceChildren(...items.map(({ post }) => publishRow(post)));
  }
}

// Calendar controls: Month / Week switch, Prev / Today / Next, Create post for tapped day.
$$('[data-cal-mode]').forEach((b) => b.addEventListener('click', () => {
  calMode = b.dataset.calMode;
  $$('[data-cal-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderCalendar();
}));
$('#calPrev').addEventListener('click', () => {
  if (calMode === 'month') calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1);
  else calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth(), calCursor.getDate() - 7);
  renderCalendar();
});
$('#calNext').addEventListener('click', () => {
  if (calMode === 'month') calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1);
  else calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth(), calCursor.getDate() + 7);
  renderCalendar();
});
$('#calToday').addEventListener('click', () => {
  calCursor = new Date();
  selectedDayKey = dateKey(calCursor);
  renderCalendar();
});

// Tap "Create post for <day>" → open Post composer with Schedule pre-filled to that date.
$('#calDayCreate').addEventListener('click', () => {
  openScreen('post');
  openPostSub('composer');
  const laterRadio = $('input[name="nWhen"][value="later"]');
  laterRadio.checked = true;
  $('#nAt').classList.remove('hidden');
  // Default to 10:00 AM on the tapped day (or 1 hour from now if tapping today past 10:00).
  const now = new Date();
  let targetTime = '10:00';
  if (selectedDayKey === dateKey(now) && now.getHours() >= 10) {
    const soon = new Date(Date.now() + 3600_000);
    targetTime = `${String(soon.getHours()).padStart(2, '0')}:${String(soon.getMinutes()).padStart(2, '0')}`;
  }
  $('#nAt').value = `${selectedDayKey}T${targetTime}`;
  checkComposer();
  $('#nCaption').focus();
});

// ---------- SCREEN 5: RESULTS ----------
const DM_LABELS = { instagram: 'Instagram DMs', messenger: 'Facebook Messenger', whatsapp: 'WhatsApp' };
const replyTime = (m) => (m == null ? '' : m < 1 ? 'under a minute' : m < 60 ? `${Math.round(m)} min` : `${Math.round(m / 60)} h`);
const kv = (label, value) => { const row = el('div', null, 'kv'); row.append(el('span', label), el('b', String(value))); return row; };

async function loadResults() {
  if (!bizId) return;
  const r = await api(`/businesses/${bizId}/social/results?days=${RESULTS_DAYS}`);
  if (RESULTS_DAYS === 30) RESULTS_30 = r;
  else if (!RESULTS_30) {
    api(`/businesses/${bizId}/social/results?days=30`).then((r30) => { RESULTS_30 = r30; paintHome(); }).catch(() => {});
  }
  const banner = $('#resultsBanner');
  banner.classList.toggle('hidden', r.live);
  banner.textContent = 'Test mode: these numbers show what would have gone out. Nothing was really posted or sent yet.';
  $('#rsPosts').textContent = String(r.posts.platformPosts);
  $('#rsPostsLabel').textContent = `Posts published (${r.posts.sent} ${r.posts.sent === 1 ? 'upload' : 'uploads'})`;
  $('#rsComments').textContent = String(r.comments.auto + r.comments.approved);
  $('#rsDms').textContent = String(r.dms.replies + r.comments.keywordDms);
  $('#rsHours').textContent = String(r.hoursSaved);
  $('#rsConsistency').textContent = `Posted on ${r.posts.daysPosted} of the last ${r.days} days.${r.posts.scheduled ? ` ${r.posts.scheduled} more ${r.posts.scheduled === 1 ? 'post is' : 'posts are'} scheduled.` : ''}`;
  const most = Math.max(1, ...r.posts.weeks.map((w) => w.posts));
  $('#rsBars').replaceChildren(...r.posts.weeks.map((w) => {
    const col = el('div', null, 'bar');
    const bar = el('i');
    bar.style.height = `${(w.posts / most) * 100}%`;
    col.append(el('span', String(w.posts)), bar, el('span', new Date(w.start).toLocaleDateString([], { day: 'numeric', month: 'short' })));
    return col;
  }));
  const plats = Object.entries(r.posts.byPlatform).sort((a, b) => (b[1].live + b[1].test) - (a[1].live + a[1].test));
  $('#rsPlatforms').replaceChildren(...(plats.length
    ? plats.map(([k, c]) => kv(STATUS?.socialPlatforms?.[k]?.label || k, c.live ? `${c.live + c.test} · ${c.live} live` : c.live + c.test))
    : [el('div', 'Nothing sent in this period yet.', 'empty')]));
  $('#rsSpeed').textContent = r.comments.medianReplyMinutes == null
    ? 'No comments answered in this period yet.'
    : `Comments answered in ${replyTime(r.comments.medianReplyMinutes)} on average.`;
  const rows = [
    kv('Comments received', r.comments.received),
    kv('Answered automatically (keywords)', r.comments.auto),
    kv('Answered by you (AI draft)', r.comments.approved),
    kv('Waiting for your reply', r.comments.waiting),
    kv('Keyword DMs sent', r.comments.keywordDms),
  ];
  for (const [ch, n] of Object.entries(r.dms.byChannel)) if (n) rows.push(kv(`People who messaged on ${DM_LABELS[ch] || ch}`, n));
  for (const t of r.comments.topRules) rows.push(kv(`Keyword "${t.keyword}" used`, `${t.uses}×`));
  $('#rsReplies').replaceChildren(...rows);
  $('#rsHow').textContent = 'Hours saved is an estimate: 4 minutes for each post on each platform, 2 minutes for each comment or DM reply, and 3 minutes for each keyword DM.';
}

$$('[data-days]').forEach((b) => b.addEventListener('click', () => {
  RESULTS_DAYS = Number(b.dataset.days);
  $$('[data-days]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  loadResults().catch((err) => alert(err.message));
}));

// ---------- Multi-client per-business OAuth connections ----------
async function loadConnections() {
  if (!bizId) return;
  CONNECTIONS = await api(`/businesses/${bizId}/social/connections`);
  const box = $('#connList');
  if (!box) return;
  const demo = ME?.role === 'demo';
  const labels = { facebook: '🔵 Facebook Page', instagram: '📸 Instagram Business', youtube: '▶️ YouTube Shorts', tiktok: '🎵 TikTok' };
  box.replaceChildren(...Object.entries(labels).map(([key, name]) => {
    const c = CONNECTIONS[key] || { connected: false };
    const row = el('div', null, 'list-row');
    const top = el('div', null, 'chips');
    top.style.justifyContent = 'space-between';
    const left = el('div', null, 'chips');
    left.append(el('b', name), el('span', c.connected ? `Connected (${c.label || 'Live'})` : 'Test mode', `chip ${c.connected ? 'done' : 'skipped'}`));
    top.append(left);
    if (c.connected && !demo) {
      const dis = el('button', 'Disconnect', 'btn danger small');
      dis.type = 'button';
      dis.addEventListener('click', async () => {
        if (!confirm(`Disconnect ${name}?`)) return;
        await api(`/businesses/${bizId}/social/connections/${key}`, { method: 'DELETE' });
        $('#nPlatforms').replaceChildren();
        await loadConnections();
        await loadPublish();
        paintHome();
      });
      top.append(dis);
    }
    row.append(top);
    return row;
  }));
  const saveBtn = $('#cnSaveBtn');
  if (saveBtn) saveBtn.disabled = demo;
}

$('#cnPlat')?.addEventListener('change', () => {
  const p = $('#cnPlat').value;
  $('#cnIdLabel').textContent = p === 'facebook' ? 'Facebook Page ID' : p === 'instagram' ? 'Instagram Business ID' : p === 'youtube' ? 'YouTube Client ID' : 'TikTok Client Key (optional if using access token)';
  $('#cnSecretLabel').textContent = p === 'youtube' ? 'YouTube Refresh Token' : p === 'tiktok' ? 'TikTok Access Token (or Refresh Token)' : 'Page / Instagram Access Token';
  $('#cnExtraWrap').classList.toggle('hidden', p !== 'youtube' && p !== 'tiktok');
});

$('#connForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#cnMsg');
  const p = $('#cnPlat').value;
  const idVal = $('#cnId').value.trim();
  const secVal = $('#cnSecret').value.trim();
  const extraVal = $('#cnExtra').value.trim();
  const label = $('#cnLabel').value.trim();
  const body = p === 'facebook' ? { pageId: idVal, token: secVal, label }
    : p === 'instagram' ? { igId: idVal, token: secVal, label }
    : p === 'youtube' ? { clientId: idVal, clientSecret: extraVal, refreshToken: secVal, label }
    : extraVal ? { clientKey: idVal, clientSecret: extraVal, refreshToken: secVal, label } : { accessToken: secVal, label };
  try {
    await api(`/businesses/${bizId}/social/connections/${p}`, { method: 'POST', body: JSON.stringify(body) });
    $('#cnId').value = '';
    $('#cnSecret').value = '';
    $('#cnExtra').value = '';
    $('#cnLabel').value = '';
    msg.className = 'msg ok';
    msg.textContent = 'Connected ✓ This platform is now Live for this business.';
    $('#nPlatforms').replaceChildren();
    await loadConnections();
    await loadPublish();
    paintHome();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

// ---------- SCREEN 6: BUSINESS SETUP, LOGINS & PASSWORD ----------
const bizForm = $('#bizForm');
const joinLines = (arr, fn) => (arr || []).map(fn).join('\n');
const splitLines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

async function loadSetup() {
  const b = await api(`/businesses/${bizId}`);
  fillForm(b);
}

function fillForm(b) {
  $('#setupTitle').textContent = b.id ? b.name : 'Set up a new business';
  for (const k of ['id', 'name', 'type', 'tagline', 'phone', 'email', 'address', 'hours', 'bookingLink', 'reviewLink', 'greeting', 'tone', 'goal', 'referralOffer']) {
    bizForm.elements[k].value = b[k] || '';
  }
  bizForm.elements.brandColor.value = b.brandColor || '#16a3b4';
  bizForm.elements.services.value = joinLines(b.services, (s) => [s.name, s.price, s.duration].filter(Boolean).join(' | '));
  bizForm.elements.faqs.value = joinLines(b.faqs, (f) => `${f.q} | ${f.a}`);
  bizForm.elements.offers.value = (b.offers || []).join('\n');
  bizForm.elements.policies.value = (b.policies || []).join('\n');
  $('#saveMsg').textContent = '';
}

$('#newBizBtn').addEventListener('click', () => {
  fillForm({});
  $('#loginsCard').classList.add('hidden');
});

bizForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = bizForm.elements;
  const body = {
    id: f.id.value, name: f.name.value, type: f.type.value, tagline: f.tagline.value, brandColor: f.brandColor.value,
    phone: f.phone.value, email: f.email.value, address: f.address.value, hours: f.hours.value,
    bookingLink: f.bookingLink.value, reviewLink: f.reviewLink.value, greeting: f.greeting.value, tone: f.tone.value,
    goal: f.goal.value, referralOffer: f.referralOffer.value,
    services: splitLines(f.services.value).map((l) => { const [name, price, duration] = l.split('|').map((x) => x.trim()); return { name, price, duration }; }),
    faqs: splitLines(f.faqs.value).map((l) => { const i = l.indexOf('|'); return i < 0 ? null : { q: l.slice(0, i).trim(), a: l.slice(i + 1).trim() }; }).filter(Boolean),
    offers: splitLines(f.offers.value),
    policies: splitLines(f.policies.value),
  };
  const msg = $('#saveMsg');
  try {
    const saved = await api('/businesses', { method: 'POST', body: JSON.stringify(body) });
    msg.className = 'msg ok';
    msg.textContent = 'Saved ✓ Your assistant now uses these details.';
    if (ME.role === 'admin') $('#loginsCard').classList.remove('hidden');
    await loadBusinesses(saved.id);
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

// Admin-only owner logins.
function suggestPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(12);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => chars[b % chars.length]).join('');
}
$('#nlGen').addEventListener('click', () => { $('#nlPw').value = suggestPassword(); });

async function loadLogins() {
  if (ME?.role !== 'admin') return;
  const list = await api(`/businesses/${bizId}/logins`);
  const box = $('#loginList');
  if (!list.length) {
    box.replaceChildren(el('div', 'No owner logins for this business yet.', 'empty'));
    return;
  }
  box.replaceChildren(...list.map((u) => {
    const row = el('div', null, 'list-row');
    const top = el('div', null, 'chips');
    top.append(el('b', u.name || u.email), el('span', u.email, 'muted'));
    const reset = el('button', 'Reset password', 'btn secondary small');
    const del = el('button', 'Remove', 'btn danger small');
    reset.type = del.type = 'button';
    reset.addEventListener('click', async () => {
      const pw = prompt(`New password for ${u.email} (8+ characters):`, suggestPassword());
      if (!pw) return;
      try { await api(`/logins/${u.id}/password`, { method: 'POST', body: JSON.stringify({ password: pw }) }); alert('Password updated.'); }
      catch (err) { alert(err.message); }
    });
    del.addEventListener('click', async () => {
      if (!confirm(`Remove login for ${u.email}?`)) return;
      try { await api(`/logins/${u.id}`, { method: 'DELETE' }); await loadLogins(); }
      catch (err) { alert(err.message); }
    });
    const acts = el('div', null, 'row');
    acts.style.marginTop = '8px';
    acts.append(reset, del);
    row.append(top, acts);
    return row;
  }));
}

$('#newLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#nlMsg');
  const email = $('#nlEmail').value.trim(), name = $('#nlName').value.trim(), password = $('#nlPw').value;
  try {
    await api(`/businesses/${bizId}/logins`, { method: 'POST', body: JSON.stringify({ email, name, password }) });
    msg.className = 'msg ok';
    msg.textContent = `Login created for ${email}.`;
    const note = `Hi${name ? ' ' + name : ''}! Your Ori Post dashboard is ready: ${location.origin}/admin\nEmail: ${email}\nPassword: ${password}`;
    $('#nlShareWa').href = `https://wa.me/?text=${encodeURIComponent(note)}`;
    $('#nlShare').classList.remove('hidden');
    $('#nlEmail').value = $('#nlName').value = $('#nlPw').value = '';
    await loadLogins();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

// Owner change password.
$('#pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#pwMsg');
  try {
    await api('/me/password', { method: 'POST', body: JSON.stringify({ current: $('#pwCurrent').value, password: $('#pwNew').value }) });
    $('#pwCurrent').value = $('#pwNew').value = '';
    msg.className = 'msg ok';
    msg.textContent = 'Password changed ✓';
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

// ---------- Install app button & "New update available" bar ----------
let installOffer = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const showInstall = (on) => $$('[data-install]').forEach((b) => b.classList.toggle('hidden', !on));

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installOffer = e;
  showInstall(!installed());
});
if (isIOS && !installed()) showInstall(true);
addEventListener('appinstalled', () => { installOffer = null; showInstall(false); });
$$('[data-install]').forEach((b) => b.addEventListener('click', async () => {
  if (!installOffer) {
    alert('To install: tap the Share button (the square with an arrow) at the bottom of Safari, then "Add to Home Screen".');
    return;
  }
  installOffer.prompt();
  await installOffer.userChoice.catch(() => {});
  installOffer = null;
  showInstall(false);
}));

// Register the service worker and surface the update bar when a new version takes over.
if ('serviceWorker' in navigator) {
  const hadVersion = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadVersion) $('#updateBar').classList.remove('hidden');
  });
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    reg.update().catch(() => {});
    setInterval(() => reg.update().catch(() => {}), 30 * 60_000);
  }).catch(() => {});
}
$('#updateNow').addEventListener('click', () => location.reload());
$('#updateLater').addEventListener('click', () => $('#updateBar').classList.add('hidden'));

// ---------- Boot ----------
setupGoogle();
if (!resetToken) {
  start().then(() => {
    if (location.hash === '#demo' && !$('#login').classList.contains('hidden')) {
      history.replaceState(null, '', location.pathname);
      $('#demoBtn').click();
    }
  });
}
