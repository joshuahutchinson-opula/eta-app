# Launch build notes

Choices made where a spec was unclear, or where the build had to do something the specs don't spell out. The simplest reading was taken each time. Grouped by stage.

## Stage 1: Foundations

- **Specs folder.** `docs/specs/` didn't exist in the repo. The 7 specs from the brief were copied in as `spec-1-…` to `spec-7-…`.
- **Test names.** Each `it(...)` is the checklist line, word for word, with straight apostrophes. Spec 2 has no sub-headings, so its file is `tests/spec-2/bring-your-crew.test.ts`.
- **spec:status** counts a checklist line as *missing* if no test carries its exact wording. Before any stage is built, every line is an `it.todo`.
- **Settings.** Every number in the specs is a `Setting` row (10 groups: fees, wallet, points, payouts, referrals, bookings, trips, tickets, accounts, business). Values the brief didn't list were seeded from the numbers in the spec text. A stored row is merged over the code defaults, so a new key appears without a migration.
- **FX.** `ExchangeRate` was replaced by `FxRate` (one rate per Jamaica day; `rateMicro` = rate × 1,000,000). The existing USD→JMD row was carried over. With no rate stored, the fallback is 157.
- **User.currency.** Defaults to USD. Existing LOCAL users were set to JMD. Choosing "I live in Jamaica" in Profile sets JMD, and it can be changed there.
- **"Recharge route".** No code generates it. It was 2 user-made `Trip` rows in production (see `docs/cleanup-deleted.md`). These are deleted by the clean-up, and the service worker caches were bumped to v2, so cached copies go too.
- **"Seeded businesses with fake perks".** Read as vendors with no owner and no location source (so created by the seed, not by a business) that carry seed-only perks (`isPremium`, `tipsJar` or `payItForward`). That's 7 vendors. Their links from trip and experience stops are cleared rather than deleting those stops.
- **Seed scripts** call `refuseInProduction()`. It refuses when `NODE_ENV=production`, when Railway says production, or when the DB URL is a Railway host.
- **Cash.** `/api/pay` only accepts the ETA Wallet; the cash option is gone.

## Stage 2: Accounts (Spec 6)

- **Password sign-up is retired.** `/api/auth/register` returns 410 `USE_EMAIL_CODE`. Existing password accounts still sign in at `/login` (the "Use my password" link), and that screen offers an email code too.
- **New accounts** come from Apple, Google or an email code only. A new email gets a 30-minute signup ticket, and the profile step (name, where you live, terms) creates the account with the email already verified.
- **Sessions.** Each sign-in creates a `Session` row (device label, IP, last used). JWTs now carry the session id and a long expiry, and the server enforces the real limit of 90 days, rolling. Tokens from before this build carry no session id, so they keep working until they expire; they just don't appear in the signed-in phones list.
- **Over 10 phones** signs out the oldest one and emails the person.
- **"This wasn't me"** signs out everywhere, pauses the account (`pausedAt`, reason `not_me`) and opens a `SupportCase`. A paused account can't top up, pay, redeem or book, but its tickets still scan. An admin unpauses it in the Stage 3 queue.
- **Face ID** is a WebAuthn passkey (Face ID, fingerprint or the phone's passcode). On a phone with no passkey, a 6-digit email code is the fallback. A confirmation lasts 5 minutes and covers one purpose. It's asked only for balance refunds, sending tickets, email/phone changes, closing the account and bank details (Spec 7).
- **Phone.** Twilio Verify with Lookup to refuse virtual numbers. A code goes by SMS; after 30 s the person can ask for WhatsApp, then a call. One account per number. Tests and any environment without Twilio keys use a fake verifier whose code is 123456. **Without the keys, any number verifies with 123456, so set them on Railway before launch.**
- **ID check provider not chosen.** `lib/id-verify.ts` has the provider interface and a fake. The fake's screen (`/account/id-check`) leaves checks "pending" outside tests. Only the result is stored (verified time, date of birth, photo for the door), never the ID image.
- **18+.** Vendors and events gained `adultOnly`. People without a confirmed age don't see them in lists. A signed-in adult does. Opening one directly asks for an age check (403 `AGE_CHECK_REQUIRED`), or returns 404 for a known minor. The towns and moments list routes take no request, so they aren't filtered. They don't list vendors or events directly.
- **"City from IP"** isn't shown on the new-sign-in email: there's no IP-to-city service. The email shows the device and time.
- **Names shown to others** are "First L." everywhere people appear (reviews, stories, replies, moments, experiences, vendor pages, the door).
- **Closing an account** first cancels future bookings and tickets under their rules, then refunds the wallet. Until Stage 7 this refund is recorded as a pending card refund; Stage 7 moves it to the ledger. A person who is the only owner of a business must hand it over first. Details are wiped after 30 days by the daily cron. Reviews, stories and transactions stay, under "Former ETA member". Signing in within 30 days reopens the account.
- **Download my data** builds a JSON file and emails a link that works for 30 days, for the owner only.
- **Business members.** `BusinessMember` links a person to a business as OWNER, MANAGER, STAFF or DOOR. Existing `Vendor.ownerId` became OWNER rows, and the old VENDOR role became EXPLORER. Until Stage 3 rewrites the business app, `requireUser` still reports `role: 'VENDOR'` for anyone with an active business role, so older vendor screens keep working.
- **Language.** New screens are in English only. The existing translations don't cover the new copy.
- **Guest links** (`?ref`, `?trip`, `?partner`, a guest trip) are remembered for 30 days on the phone and applied after sign-in.
