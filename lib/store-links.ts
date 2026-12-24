// lib/store-links.ts — the app's store listings. The one place to set them:
// while a link is null, every App Store / Google Play button on the website
// reads "Coming soon" and leads to the waitlist (/web/get-the-app#waitlist).
// Paste the real listing URL here the day the app is live.
export const STORE_LINKS: { ios: string | null; android: string | null } = {
  ios: null,
  android: null
}
