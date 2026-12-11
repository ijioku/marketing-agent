// Ori Post as its own product: the same code, run with APP_MODE=social, becomes a separate website
// with its own name, front page, demo and app icon text, showing only the social media tools.
// It is deployed as a second Render service from this same repository, so every fix reaches both products.

// True when this server runs as Ori Post instead of the Marketing Agent.
export const SOCIAL_APP = process.env.APP_MODE === 'social';

// Swap one piece of text for another, and stop the server at startup if the text isn't found,
// so a later edit to admin.html can never silently break the Ori Post page.
function swap(html, from, to, all = false) {
  // The text must be there.
  if (!html.includes(from)) throw new Error(`social-app: text not found in admin.html: ${from.slice(0, 60)}`);
  // Replace every copy, or just the first.
  return all ? html.replaceAll(from, to) : html.replace(from, to);
}

// Turn the Marketing Agent's sign-in page + dashboard into the Ori Post version.
export function socialHtml(html) {
  // Mark the page, so the styles and script switch to social mode.
  html = swap(html, '<html lang="en">', '<html lang="en" data-app="social">');
  // The tab title and what Google shows as the link text.
  html = swap(html, 'Marketing Agent · AI assistant for WhatsApp, social media and your website', 'Ori Post · Post once to Instagram, Facebook, TikTok and YouTube');
  // The text Google shows under the link.
  html = swap(html, 'An AI assistant that answers your customers on WhatsApp, social media and your website day and night, saves every inquiry, and writes the messages that bring past customers back. Built for Nigerian businesses.', 'Upload a photo or video once, tick your platforms and press Send, or schedule it. AI writes your captions and plans your week of posts. Built for Nigerian businesses.');
  // The title shown when the link is shared on WhatsApp and social media.
  html = swap(html, 'Marketing Agent: never leave a customer on read', 'Ori Post: post once, everywhere');
  // The text shown under it.
  html = swap(html, 'An AI assistant that answers WhatsApp, social media and your website day and night. Try the live demo, no sign-up needed.', 'One upload, every platform, on schedule. AI writes the captions. Try the live demo, no sign-up needed.');
  // The share picture's description (twice: the tag and the structured data).
  html = swap(html, 'Marketing Agent: an AI assistant replying to a hotel guest on WhatsApp', 'Ori Post: one post sent to every platform', true);
  // The structured-data description for Google.
  html = swap(html, 'AI assistant that answers customers on WhatsApp, social media and websites, saves inquiries and drafts marketing messages for small businesses.', 'Social media manager that posts one upload to Instagram, Facebook, TikTok and YouTube, schedules posts and writes captions with AI.');
  // Every other mention of the product name (logo text, site name).
  html = swap(html, 'Marketing Agent', 'Ori Post', true);
  // The big headline on the front page.
  html = swap(html, 'Never leave a customer on read.', 'Post once. Everywhere.');
  // The sentence under it.
  html = swap(html, 'Your AI assistant answers customers on WhatsApp, social media and your website, day and night, then writes the messages that bring past customers back. You just approve.', 'Upload your photo or video once, tick Instagram, Facebook, TikTok and YouTube, and press Send, or pick a time. AI writes your captions, plans your week, replies to comments and answers DMs. You just approve.');
  // The note under the demo button.
  html = swap(html, 'Opens the dashboard of the sample hotel in the chat, with real-looking data. Click anything: it resets itself.', 'Opens a sample hotel\'s social media dashboard. Plan a week, write a caption, send a post: nothing is really posted, and it resets itself.');
  // The phone preview's header: the assistant instead of the hotel.
  html = swap(html, '<span class="avatar">LB</span><div><b>Lagoon Breeze Hotel</b><small>● Assistant online, replies instantly</small></div>', '<span class="avatar">OP</span><div><b>Ori Post</b><small>● Your posting assistant</small></div>');
  // The card that slides in at the end of the preview.
  html = swap(html, '<span class="ico">🔔</span><div><b>New inquiry: Chinedu</b><span>Room this Friday, 0803 000 2233</span></div>', '<span class="ico">✅</span><div><b>Posted to 4 platforms</b><span>Instagram · Facebook · TikTok · YouTube</span></div>');
  // The caption under the preview.
  html = swap(html, 'A conversation your assistant could have at 11pm tonight.', 'One upload. Four platforms. Zero copy-pasting.');
  // The footer line.
  html = swap(html, 'Made in Lagos for hotels, restaurants, salons and every business that lives on WhatsApp.', 'Made in Lagos for brands, restaurants, salons and every business that lives on social media.');
  // The demo banner inside the dashboard.
  html = swap(html, 'You\'re exploring a sample hotel. Approve emails, delete contacts, follow up guests: nothing is really sent.', 'You\'re exploring a sample hotel\'s social media. Plan a week, upload a photo, send or schedule a post: nothing is really posted.');
  // The Conversations tab is called DMs in Ori Post.
  html = swap(html, '<button data-tab="chats">Conversations</button>', '<button data-tab="chats">DMs</button>');
  // Its description talks about social DMs.
  html = swap(html, 'Every chat your assistant had on the website, WhatsApp and Instagram.', 'Every DM your assistant answered on Instagram, Facebook Messenger and WhatsApp, day and night.');
  // Drop the demo banner's link to the hotel's customer chat page (a Marketing Agent feature).
  html = swap(html, ' <a id="demoCustomerLink" href="/demo/lagoon-breeze-hotel?from=dashboard">See what the hotel\'s customers see</a>', '');
  // Hand back the finished page.
  return html;
}

// The install-as-app details (name and description on the phone's home screen) for Ori Post.
export const socialManifest = {
  // The full app name.
  name: 'Ori Post',
  // The short name under the home-screen icon.
  short_name: 'Ori Post',
  // One line about the app.
  description: 'Post once to Instagram, Facebook, TikTok and YouTube. Schedule posts and write captions with AI.',
  // A fixed identity, so the installed app stays the same app after updates.
  id: '/admin',
  // Open the dashboard when the app is launched.
  start_url: '/admin',
  // The app may use every page of the site.
  scope: '/',
  // Open full screen, without the browser bar.
  display: 'standalone',
  // Splash screen colour (Calm Breeze warm cream).
  background_color: '#f7f4ee',
  // Phone status-bar colour (Calm Breeze dark navy).
  theme_color: '#0d1620',
  // The same icons as the Marketing Agent for now.
  icons: [
    // Small icon.
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    // Large icon.
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    // Large icon that phones may crop into a circle or rounded square.
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    // Sharp Ori Post post-and-send icon at any size.
    { src: '/oripost-icon.svg', sizes: 'any', type: 'image/svg+xml' },
  ],
};

// In social mode, rename the product in other pages (privacy, terms); otherwise leave them as they are.
export const brand = (text) => (SOCIAL_APP ? text.replaceAll('Marketing Agent', 'Ori Post') : text);
