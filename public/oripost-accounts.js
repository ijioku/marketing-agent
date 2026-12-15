// oripost-accounts.js: integrates the Zero-Knowledge Account Setup Assistant inside Ori Post.
// 100% local in-browser Web Crypto: passwords, emails, and vaults NEVER touch the Ori Post server or AI.

import {
  SETUP_PLATFORMS,
  generatePassword,
  suggestHandles,
  buildBio,
  encryptVault,
  decryptVault,
} from './vault-crypto.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};

let zkAccounts = [];

// Copy text to clipboard with a short button confirmation.
async function copyText(text, btn) {
  const orig = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Copied ✓';
    setTimeout(() => { btn.textContent = orig; }, 1400);
  } catch {
    btn.textContent = 'Select & copy';
    setTimeout(() => { btn.textContent = orig; }, 1400);
  }
}

// Render platform checkboxes inside the Ori Post Account Setup card.
const platBox = $('#zkPlatforms');
if (platBox) {
  platBox.replaceChildren(...SETUP_PLATFORMS.map((p) => {
    const lab = el('label', null, 'plat-pill');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = p.id;
    cb.checked = ['instagram', 'facebook', 'tiktok', 'youtube'].includes(p.id);
    lab.append(cb, el('span', `${p.icon} ${p.name}`));
    return lab;
  }));
}

// Encryption self-test (for client demos): reports honestly and fails if anything goes wrong.
$('#zkProofBtn')?.addEventListener('click', async () => {
  const out = $('#zkProofOut');
  out.classList.remove('hidden');
  out.textContent = 'Running the encryption self-test…';
  const beforeNet = performance.getEntriesByType('resource').length;
  const sampleSecret = { email: 'client-proof@example.com', password: generatePassword(16) };
  const master = 'DemoMaster!2026';
  const env = await encryptVault(sampleSecret, master, 50_000);
  const raw = JSON.stringify(env);
  const containsPlain = raw.includes(sampleSecret.email) || raw.includes(sampleSecret.password);
  const recovered = await decryptVault(env, master);
  const afterNet = performance.getEntriesByType('resource').length;
  const netDelta = Math.max(0, afterNet - beforeNet);
  // True when the unlocked copy matches the original password.
  const matched = recovered.password === sampleSecret.password;
  // The test only passes when nothing leaked, no request was made and unlocking worked.
  const passed = !containsPlain && netDelta === 0 && matched;

  out.replaceChildren(
    el('b', passed ? '✅ Self-test passed' : '❌ Self-test failed: see the lines below'),
    el('div', `1. Made a sample password in this browser: ${sampleSecret.password.slice(0, 4)}••••••••••••`),
    el('div', `2. Locked it with PBKDF2-SHA256 + AES-GCM-256. Start of the locked text: ${env.cipher.slice(0, 42)}…`),
    el('div', `3. Can the password or email be read in the locked text? ${containsPlain ? 'YES (FAIL)' : 'NO'}`),
    el('div', `4. Network requests made while the test ran: ${netDelta}${netDelta === 0 ? '' : ' (FAIL)'}`),
    el('div', `5. Unlocking with the master password gave back the same password? ${matched ? 'YES' : 'NO (FAIL)'}`),
    el('div', 'This test runs OriPost\'s own code. To check it independently, follow "Check it yourself" above.')
  );
});

// Pre-fill brand name/niche/offer/link from the active Business setup form (never copies secrets).
$('#zkPrefillBtn')?.addEventListener('click', () => {
  const form = $('#bizForm');
  if (!form) return;
  $('#zkBizName').value = form.elements.name?.value || '';
  $('#zkBizNiche').value = form.elements.type?.value || form.elements.tagline?.value || '';
  $('#zkBizCity').value = (form.elements.address?.value || '').split(',').pop()?.trim() || 'Lagos';
  $('#zkBizOffer').value = (form.elements.offers?.value || '').split('\n')[0]?.trim() || '';
  $('#zkBizLink').value = form.elements.bookingLink?.value || '';
});

// Generate multi-account kit + unique local passwords.
$('#zkGenBtn')?.addEventListener('click', () => {
  const name = $('#zkBizName').value.trim();
  if (!name) { alert('Enter a business or brand name first.'); $('#zkBizName').focus(); return; }
  const niche = $('#zkBizNiche').value.trim();
  const city = $('#zkBizCity').value.trim();
  const email = $('#zkBizEmail').value.trim();
  const offer = $('#zkBizOffer').value.trim();
  const bookingLink = $('#zkBizLink').value.trim();
  const handles = suggestHandles(name, city);
  const chosenIds = $$('#zkPlatforms input:checked').map((c) => c.value);
  const selected = SETUP_PLATFORMS.filter((p) => chosenIds.includes(p.id));
  const customName = $('#zkCustomName').value.trim();
  const customUrl = $('#zkCustomUrl').value.trim();
  if (customName) {
    selected.push({
      id: 'custom',
      name: customName,
      icon: '🌐',
      bioMax: 200,
      signupUrl: /^https?:\/\//i.test(customUrl) ? customUrl : '',
      tip: 'Complete sign-up on the official site and mark Created when finished.',
    });
  }
  if (!selected.length) { alert('Tick at least one platform.'); return; }
  zkAccounts = selected.map((p) => ({
    platform: p.name,
    icon: p.icon,
    signupUrl: p.signupUrl,
    tip: p.tip,
    email,
    handle: handles[0],
    handleAlts: handles.slice(1),
    bio: buildBio({ name, niche, city, offer, bookingLink }, p.bioMax),
    password: generatePassword(16),
    done: false,
  }));
  $('#zkKitWrap').classList.remove('hidden');
  $('#zkVaultMsg').textContent = '';
  renderZkCards();
});

function renderZkCards() {
  const doneCount = zkAccounts.filter((a) => a.done).length;
  $('#zkProgress').textContent = `${doneCount} / ${zkAccounts.length} done`;
  $('#zkCards').replaceChildren(...zkAccounts.map((a) => {
    const card = el('div', null, `item-card${a.done ? ' approved' : ''}`);
    const head = el('div', null, 'item-head');
    head.style.justifyContent = 'space-between';
    head.append(el('b', `${a.icon} ${a.platform}`));
    const btns = el('div', null, 'chips');
    if (a.signupUrl) {
      const link = el('a', 'Open sign-up ↗', 'btn small');
      link.href = a.signupUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      btns.append(link);
    }
    const doneBtn = el('button', a.done ? 'Created ✓' : 'Mark created', `btn small ${a.done ? '' : 'secondary'}`);
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', () => { a.done = !a.done; renderZkCards(); });
    btns.append(doneBtn);
    head.append(btns);
    card.append(head);

    const addLine = (label, val, onInput, secret = false) => {
      card.append(el('label', label));
      const row = el('div', null, 'row');
      row.style.marginTop = '4px';
      const inp = document.createElement('input');
      inp.type = secret ? 'password' : 'text';
      inp.value = val;
      inp.style.flex = '1 1 180px';
      inp.addEventListener('input', () => onInput(inp.value));
      const cp = el('button', 'Copy', 'btn secondary small');
      cp.type = 'button';
      cp.addEventListener('click', () => copyText(inp.value, cp));
      row.append(inp, cp);
      if (secret) {
        const sh = el('button', 'Show', 'btn secondary small');
        sh.type = 'button';
        sh.addEventListener('click', () => { inp.type = inp.type === 'password' ? 'text' : 'password'; sh.textContent = inp.type === 'password' ? 'Show' : 'Hide'; });
        const rg = el('button', 'New', 'btn secondary small');
        rg.type = 'button';
        rg.addEventListener('click', () => { inp.value = generatePassword(16); onInput(inp.value); });
        row.append(sh, rg);
      }
      card.append(row);
    };

    addLine('Email / phone (stays on your device)', a.email, (v) => { a.email = v; });
    addLine(`Handle (backups: ${a.handleAlts.join(', ')})`, a.handle, (v) => { a.handle = v; });
    addLine('Unique local password', a.password, (v) => { a.password = v; }, true);

    card.append(el('label', 'Bio (sized for this platform)'));
    const bio = document.createElement('textarea');
    bio.value = a.bio;
    bio.style.minHeight = '76px';
    bio.addEventListener('input', () => { a.bio = bio.value; });
    const cpBio = el('button', 'Copy bio', 'btn secondary small');
    cpBio.type = 'button';
    cpBio.style.marginTop = '8px';
    cpBio.addEventListener('click', () => copyText(bio.value, cpBio));
    card.append(bio, cpBio, el('p', `💡 ${a.tip}`, 'muted'));
    return card;
  }));
}

// Download locally encrypted .orivault.json file.
$('#zkDownloadBtn')?.addEventListener('click', async () => {
  const msg = $('#zkVaultMsg');
  const pw1 = $('#zkMasterPw').value;
  const pw2 = $('#zkMasterPw2').value;
  if (pw1.length < 8) { msg.className = 'msg err'; msg.textContent = 'Master password must be at least 8 characters.'; return; }
  if (pw1 !== pw2) { msg.className = 'msg err'; msg.textContent = 'Master passwords do not match.'; return; }
  try {
    msg.className = 'msg';
    msg.textContent = 'Encrypting locally…';
    const env = await encryptVault({
      business: $('#zkBizName').value.trim(),
      createdAt: new Date().toISOString(),
      accounts: zkAccounts.map(({ platform, email, handle, password, bio, done }) => ({ platform, email, handle, password, bio, done })),
    }, pw1);
    const blob = new Blob([JSON.stringify(env, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = ($('#zkBizName').value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'accounts').slice(0, 30);
    a.href = url;
    a.download = `${slug}.orivault.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    msg.className = 'msg ok';
    msg.textContent = `Encrypted vault downloaded (${a.download}). Ori Post servers never saw your passwords.`;
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

// Wipe passwords from screen.
$('#zkWipeBtn')?.addEventListener('click', () => {
  zkAccounts = [];
  $('#zkCards').replaceChildren();
  $('#zkKitWrap').classList.add('hidden');
  $('#zkMasterPw').value = '';
  $('#zkMasterPw2').value = '';
  $('#zkBizEmail').value = '';
});

// Unlock a saved .orivault.json file locally.
$('#zkUnlockBtn')?.addEventListener('click', async () => {
  const file = $('#zkVaultFile').files[0];
  const pw = $('#zkUnlockPw').value;
  const msg = $('#zkUnlockMsg');
  if (!file) { msg.className = 'msg err'; msg.textContent = 'Choose a .orivault.json file first.'; return; }
  if (!pw) { msg.className = 'msg err'; msg.textContent = 'Enter your master password.'; return; }
  try {
    const env = JSON.parse(await file.text());
    const data = await decryptVault(env, pw);
    msg.className = 'msg ok';
    msg.textContent = `Unlocked "${data.business || 'Vault'}" (${data.accounts?.length || 0} accounts).`;
    $('#zkLockBtn').classList.remove('hidden');
    $('#zkUnlocked').replaceChildren(...(data.accounts || []).map((a) => {
      const card = el('div', null, 'item-card');
      card.append(el('b', a.platform));
      for (const [label, val, secret] of [['Email', a.email || '—', false], ['Handle', a.handle || '—', false], ['Password', a.password || '—', true]]) {
        card.append(el('label', label));
        const row = el('div', null, 'row');
        row.style.marginTop = '4px';
        const inp = document.createElement('input');
        inp.readOnly = true;
        inp.type = secret ? 'password' : 'text';
        inp.value = val;
        inp.style.flex = '1 1 180px';
        const cp = el('button', 'Copy', 'btn secondary small');
        cp.type = 'button';
        cp.addEventListener('click', () => copyText(val, cp));
        row.append(inp, cp);
        if (secret) {
          const sh = el('button', 'Show', 'btn secondary small');
          sh.type = 'button';
          sh.addEventListener('click', () => { inp.type = inp.type === 'password' ? 'text' : 'password'; sh.textContent = inp.type === 'password' ? 'Show' : 'Hide'; });
          row.append(sh);
        }
        card.append(row);
      }
      return card;
    }));
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});

$('#zkLockBtn')?.addEventListener('click', () => {
  $('#zkUnlocked').replaceChildren();
  $('#zkUnlockPw').value = '';
  $('#zkVaultFile').value = '';
  $('#zkUnlockMsg').textContent = 'Locked and wiped from screen.';
  $('#zkLockBtn').classList.add('hidden');
});
