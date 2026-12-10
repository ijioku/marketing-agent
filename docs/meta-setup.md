# Connect a real Facebook Page + Instagram account (Orikella Social, step 5)

About 20–30 minutes. Free. You do the clicking; the app does the posting.
Meta changes button names now and then, so if a label is slightly different, pick the closest match.

## What you need first
- A **Facebook Page** you manage (your own test page is fine).
- An **Instagram Professional account** (Business or Creator) **linked to that Page**.
  Instagram app → Settings → Account type and tools → Switch to professional account.
  Then link it: Facebook Page → Settings → Linked accounts → Instagram → Connect.
- Cloud storage (step 4, Cloudflare R2) set up. Instagram can only post a photo or video it can download from a link, and R2 gives it that link. Text-only Facebook posts work without it.

## 1. Create the Meta app
1. Go to **developers.facebook.com** → log in with the Facebook account that manages the Page → **My Apps** → **Create app**.
2. App name: `Orikella Social`. Contact email: yours.
3. Use cases: tick **"Manage everything on your Page"** and **"Manage messaging & content on Instagram"**. (If you see app types instead, choose **Business**.)
4. Business portfolio: skip for now, or pick yours if you have one.
5. Create the app. It starts in **Development mode**: it works for you (the app's admin) without Meta's review. That's all we need to post one real test post.

## 2. Get a Page access token
1. Open **developers.facebook.com/tools/explorer** (Graph API Explorer).
2. Top right: pick your app **Orikella Social**. Under "User or Page", choose **User Token**.
3. Add these permissions:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`
   For comment replies and DMs (steps 6–7), also add: `pages_manage_engagement`, `pages_messaging`, `pages_manage_metadata`, `instagram_manage_comments`, `instagram_manage_messages`
4. Click **Generate Access Token** and approve the popup (choose your Page and Instagram account when asked).
5. Make the token last longer: click the blue **ⓘ** next to the token → **Open in Access Token Tool** → **Extend Access Token** → copy the new (60-day) token and paste it back into the Explorer's token box.
6. In the Explorer's query box type `me/accounts` and press **Submit**. You'll see your Page with:
   - `id` → this is your **FACEBOOK_PAGE_ID**
   - `access_token` → this is your **FACEBOOK_PAGE_TOKEN** (made from a 60-day token, so it doesn't expire unless you change your password or remove the app)
7. Now type `<your page id>?fields=instagram_business_account` and press **Submit**. The `id` inside `instagram_business_account` is your **INSTAGRAM_BUSINESS_ID**.

**Never paste these tokens into a chat.** They give posting access to your Page.

## 3. Put the values in the app
In `.env` (on your computer) **and** in Render → your service → **Environment**:

```
# Which business in the dashboard these accounts belong to (e.g. kobain-kulture).
SOCIAL_LIVE_BUSINESS=kobain-kulture
# From step 2.6.
FACEBOOK_PAGE_ID=xxxx
# From step 2.6 (secret).
FACEBOOK_PAGE_TOKEN=xxxx
# From step 2.7 (leave empty to connect Facebook only).
INSTAGRAM_BUSINESS_ID=xxxx
```

Render restarts by itself after you save. The startup log shows `Live posting: Facebook, Instagram → kobain-kulture`.

## 4. Post one real test post
1. Open the dashboard → pick that business → **Social posts** → **New post**.
2. Facebook and Instagram now show **Live** (the others still say Test).
3. Add a photo, write a caption, tick Facebook and Instagram, press **Send now**.
4. Each platform shows **Posted** with a link to the post, or a plain-English reason if Meta refused it.

## 5. Comments and DMs (replies, keyword → DM)
So Meta tells the app about new comments and DMs:
1. In the Meta app → **Webhooks** (or Use cases → Customize → Webhooks): Callback URL `https://<your-render-address>/webhooks/meta`, Verify token = any word you choose. Put the same word in Render as `META_VERIFY_TOKEN`, and the app's **App secret** (App settings → Basic) as `META_APP_SECRET`.
2. Subscribe the **Page** object to `feed` and `messages`, and the **Instagram** object to `comments` and `messages`.
3. Connect the Page to the app: in Graph API Explorer (with the Page token) send **POST** `<page id>/subscribed_apps?subscribed_fields=feed,messages`.
4. Test: comment **PRICE** under one of your posts from another account. You should get a public reply and a DM within seconds, and it shows in **Comments**. Other comments appear there with an AI reply for you to approve.

## Later (not needed for the test)
- To post for **clients** (not just your own Page), Meta must review the app: privacy policy link, a short screen-recording of the app, and a test login (step 9 in NEXT-STEPS). After that, clients connect their own Page with a "Connect Facebook" button instead of tokens in `.env`.
- The same app is reused for comment replies (step 6) and keyword DMs (step 7).
