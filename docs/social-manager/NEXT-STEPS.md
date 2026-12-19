# OriMarket, OriSocial, OriPost, OriKey & OriMaestro: NEXT STEPS

Updated 2026-12-19. **OriPost is live** at https://oripost.onrender.com/admin, with Neon + R2 set in Render and the encryption self-test passing. Next: connect Facebook/Instagram and make the first real post.

## Interrupted Task (Do This First!)
- **No broken builds or half-finished edits** from this handoff chat (`C:\dev\account-setup-assistant` / `ijioku/orikey` is clean).
- **Resume immediately at Task 1 below:** connect Facebook/Instagram in **⚙️ Business setup → Connected social accounts** and send the first real live post on https://oripost.onrender.com/admin (then check Task 2 Render repo link `ijioku/orichestra` and Task 3 OriKey `chrome://extensions` reload + Facebook gender test).

## Final Product Lineup
1. **`OriMarket`**: the main suite uniting OriSocial, OriPost, and OriKey (with OriMaestro built in).
2. **`OriMaestro`** *(formerly Orichestra / internal code name `pilot`)*: voice + screen/computer-control mode ("talk to your computer in any language"). Already built in Arizen Terminal (`pilot.ts`, `orichestra.ts`, `pilot.rs`, `pilot.ps1`); plugs into OriMarket, OriSocial, OriPost, and OriKey (Guide mode only) via port `7420` (`link_server.rs`) and `OriGuard`.
3. **`OriSocial`** *(formerly Orichestra / Marketing Agent)*: the full AI social media manager (plans, writes captions, replies to comments/DMs, schedules, Results tab). Repo `C:\dev\orikella-notes\orichestra` (GitHub `ijioku/orichestra` — keep repo name as-is until Render is updated).
4. **`OriPost`**: standalone multi-platform poster. Same codebase as OriSocial, run with `APP_MODE=social` (Render service `oripost`).
5. **`OriKey`**: standalone zero-knowledge account creator in `C:\dev\account-setup-assistant` (web app + Chrome side-panel extension, GitHub `ijioku/orikey`).

## Rules (don't break these)
- **Official APIs only.** Never bypass SMS codes or CAPTCHAs. Never hold client passwords; OriPost uses revocable OAuth tokens per business.
- **Be honest about the self-test:** it runs the app's own code, so it's a demo, not proof. Real proof = the F12 → Network check, CSP `connect-src`, or an independent audit.
- **1-shot instructions for Dozen:** exact key name, exact value/format, exact URL + clicks, in clear simple numbered steps.
- Secrets only in `.env` / Render. Run AgentShield + the security checklist before deploys. Comment every code line in plain English. No AI attribution. Git identity `ijioku`.
- Naira pricing: ₦30,000–₦80,000/month per business.

## NEXT: Open Tasks

### 1. [ ] First real live post on OriPost (IMMEDIATE)
- **Status:** Dozen has the click-by-click steps for creating the Meta app `OriPost`, getting a Page token in Graph API Explorer, and pasting Page ID + token (Facebook) and Instagram ID + the same token (Instagram) in **⚙️ Business setup → Connected social accounts**.
- Then: **✏️ Post** → upload 1 JPEG → **Post now** → check it appears on Facebook + Instagram.
- Later: YouTube Shorts + TikTok (`docs/youtube-tiktok-setup.md`).

### 2. [ ] Check Render still deploys after the GitHub repo rename
- The repo was renamed from `ijioku/marketing-agent` to `ijioku/orichestra`. In Render, open each service (`oripost` and the old `marketing-agent` one) → **Settings → Build & Deploy → Repository** and confirm it shows `ijioku/orichestra`; if not, click **Edit** and pick it.
- Optional: rename the Render service's display name to `orichestra` (Settings → Name). Its web address `marketing-agent-8qmi.onrender.com` can't change; use a custom domain for that.

### 3. [ ] Polish the OriKey Chrome extension
- Fixed `pickCustomDropdown` in `C:\dev\account-setup-assistant\chrome-extension\sidepanel.js` (unconfirmed: added `aria-labelledby` trigger match, `pointerdown`/`mousedown`/`mouseup`/`click` sequence, `aria-controls`/`aria-owns` scoping, `[role="radio"]`/`span` option selectors, and retry polling for Facebook's `facebook.com/reg/` **Select your gender** dropdown). Click **↻ Reload** on `chrome://extensions` and test; also test TikTok, YouTube and X sign-up pages.

### 4. [ ] Optional later
- Add the CSP `connect-src` lock to OriPost's account setup page (as OriKey standalone has).
- Desktop installer for OriPost; 1-click Meta/TikTok OAuth for self-serve clients; delete the old `orikella-social` Render service if it still exists.

## Reference
- **Code folder:** `C:\dev\orikella-notes\orichestra` (GitHub `https://github.com/ijioku/orichestra`, private). Latest commit `a4c8197` (Orichestra rename + honest self-test); `65eaf84` removed the duplicate Account setup screen.
- **Live URLs:** OriPost https://oripost.onrender.com/admin (Render `srv-dcdkft6k1f9s738u8eq0`, username `admin`, password = `ADMIN_PASSWORD` in Render → oripost → Environment) · Orichestra https://marketing-agent-8qmi.onrender.com/admin.
- **Render env for oripost:** `ADMIN_PASSWORD`, `APP_MODE`, `DATABASE_URL` (Neon project `Oripost`), `NODE_ENV`, `R2_ACCOUNT_ID`, `R2_BUCKET` (`oripost-uploads`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `TRUST_PROXY=1`. R2 token name: `oripost-render`.
- **Run locally (PowerShell Normal):** `cd C:\dev\orikella-notes\orichestra` then `$env:APP_MODE='social'; npm start` → http://localhost:3000/admin. Tests: `npm test` (**44 pass**).
- **OriKey locally (PowerShell Normal):** `cd C:\dev\account-setup-assistant` then `npm start` → http://localhost:3050. Repo `https://github.com/ijioku/orikey`.
- **Notes:** `server.js` caches HTML at startup, so restart Node after editing `oripost.html`. `sw.js` cache is `ma-shell-v17`; bump it when the page changes. Don't commit the 2 untracked files in `docs/screenshots/`. Render's `render.yaml` service name stays `marketing-agent` on purpose.
