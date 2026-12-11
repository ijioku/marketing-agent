# Connect a real YouTube channel + TikTok account (Ori Post)

Free official APIs (OAuth — Ori Post never sees or stores your passwords).
You can test both on a spare account right away before applying for public client access.

## 1. YouTube Shorts (YouTube Data API v3 — free)

1. Open **console.cloud.google.com** → create a project (e.g. `Ori Post`).
2. Go to **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.
3. Go to **APIs & Services → OAuth consent screen**:
   - Choose **External** → fill in app name (`Ori Post`) and your email.
   - Under **Test users**, add the Gmail address of your spare YouTube channel.
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Type: **Web application**.
   - Authorized redirect URI: `https://developers.google.com/oauthplayground`
   - Copy your **Client ID** (`YOUTUBE_CLIENT_ID`) and **Client Secret** (`YOUTUBE_CLIENT_SECRET`).
5. Get your **Refresh Token** once:
   - Open **developers.google.com/oauthplayground**.
   - Click the gear icon (top right) → tick **Use your own OAuth credentials** → paste your Client ID and Client Secret.
   - In Step 1 (left), enter scope `https://www.googleapis.com/auth/youtube.upload` → click **Authorize APIs** → sign into your spare YouTube channel.
   - In Step 2, click **Exchange authorization code for tokens** → copy the **Refresh token** (`YOUTUBE_REFRESH_TOKEN`).
6. Add these in **Render → `oripost` → Environment** (or local `.env`, **never in chat**):

```
SOCIAL_LIVE_BUSINESS=your-business-id
YOUTUBE_CLIENT_ID=xxxx
YOUTUBE_CLIENT_SECRET=xxxx
YOUTUBE_REFRESH_TOKEN=xxxx
# Optional: private (default, safest for testing), unlisted, or public.
YOUTUBE_PRIVACY=private
```

## 2. TikTok (Content Posting API v2 — free Sandbox mode)

1. Open **developers.tiktok.com** → log in → **Manage apps → Create an app** (e.g. `Ori Post`).
2. Add the **Content Posting API** product (includes `video.publish` scope).
3. Switch to **Sandbox** tab → add your spare TikTok account as a **Target User** and accept the invite in the TikTok app.
4. Generate an OAuth token for your spare account using TikTok's OAuth flow (`video.publish` scope).
5. Add these in **Render → `oripost` → Environment** (or local `.env`, **never in chat**):

```
SOCIAL_LIVE_BUSINESS=your-business-id
# Option A (auto-refreshing — recommended):
TIKTOK_CLIENT_KEY=xxxx
TIKTOK_CLIENT_SECRET=xxxx
TIKTOK_REFRESH_TOKEN=xxxx
# Option B (quick sandbox test with a single token):
# TIKTOK_ACCESS_TOKEN=xxxx
# Sandbox posts must use SELF_ONLY (default) until TikTok approves the app for public posting.
TIKTOK_PRIVACY=SELF_ONLY
```

Once saved, restart Ori Post (Render restarts automatically). The startup log will show `Live posting: youtube, tiktok → your-business-id`, and the Post screen will mark YouTube Shorts and TikTok as **Live**.
