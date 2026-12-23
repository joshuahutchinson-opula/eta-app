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

## Stage 3: Business App (Spec 7 without money)

- **No vendor or admin screens were in the guest app.** Only the `/api/vendor-app` routes and a few admin-gated API routes existed. The Business App is now at `/biz`: a separate PWA on the same server (manifest `/biz.webmanifest` with scope `/biz`, and its own service worker `biz-sw.js`). The guest app keeps no vendor or admin screens. Profile shows one "ETA Business" link to people on a business team and to admins.
- **Existing businesses start Live.** Every vendor already listed was set to LIVE by the migration. New businesses start APPLIED. Guest lists (inside `withViewer`) only return LIVE businesses, and events whose business is LIVE. Detail pages return 404 to anyone outside the business's team.
- **Go-live checklist:** at least one photo, at least one label, a menu or a price range, and opening hours. Bookable availability joins the checklist with the Stage 4 booking system.
- **Approval** needs an owner with a verified ID, bank details plus TRN, and the agreement accepted with a typed name. Drivers (category TRANSPORT) and tour operators (label "tour") also need a licence that ETA has marked checked.
- **Roles.** `lib/biz.ts` holds the staff roles table, checked on every request, so removing someone takes effect on their next tap. There's an extra DOOR role (Door mode only) for promoters' door staff in Spec 5. Managers get a refund limit and an optional "sees money" switch, both set by the owner.
- **Admins and businesses.** Admins are no longer treated as owners of every business. They can help with a listing, bookings or the door with a written reason, but never with money, refunds or staff.
- **Admin reasons.** Every admin-power write needs a reason. Admin tools take it in the body (`/api/biz/admin/actions`); any other admin route takes the `X-Admin-Reason` header, checked in `requireUser({ role: 'ADMIN' })`. Both write an `AdminAction` row with who did it. The generic log row is written before the route runs, so it also records attempts that then fail validation.
- **Second admin.** Removing a business, and refunds over `business.secondAdminRefundOverUsdCents` (US$500), are filed as PENDING and run only when a different admin approves. Neither the asking admin nor the approving one may act on their own account, or on a business they belong to.
- **Money records.** The admin "manual transaction" POST was removed. Refunds and point adjustments are new, reasoned rows written by the admin tools; nothing edits an old row.
- **Paying needs the live code.** `/api/pay` now takes the live QR code instead of a vendor id, matching Spec 1 ("no paying without scanning"). Codes are signed, last 60 s, rotate every 30 s, and carry the business and the staff member showing them, plus the bill if there is one. The printed QR cards still log visits and points, but can't take payment. `/api/pay`, `/api/pay/scan`, Show QR, Make a bill and vendor refunds are all behind PAYMENTS_LIVE.
- **"Within 3 seconds".** The Today screen asks for new payments every 2 seconds. There's no websocket server on this Railway setup.
- **Refunds** go back to the guest's wallet for now. Stage 7 moves them onto the ledger: waiting money first, then the next payout, and ETA's fee returned on a full refund.
- **Bank details.** The account number is stored encrypted (AES-256-GCM) with `BANK_DETAILS_KEY`, falling back to `JWT_SECRET`; screens show the last 4 digits. Changing them needs Face ID/passcode and an email code, holds the next payout 3 days and emails every owner. **The SMS notice isn't sent:** Twilio Verify only sends codes, and no SMS sender is set up.
- **Owner's choices.** "Closed for a while" pauses the business and the owner can reopen it. A pause put on by ETA can only be lifted by ETA. "Leave ETA" removes the business at once, with no second admin: it's the owner's own decision, and the second-admin rule covers admins.
- **Closed today** applies to the Jamaica day. It hides the business from Near you now, makes "Open now" read closed, and refuses new bookings for that day.
- **Admin queue.** Applications, content (name and location changes), fraud (paused accounts and businesses, open fraud alerts), reports and support are in now. The Bookings and payments queue (Spec 3 problems) and the Referrals queue (Spec 2) arrive with those stages.
- **The Money screen** shows only totals until Stage 7.

## Stage 4: Trips, crew and bookings (Specs 4 and 3)

- **One trip.** The group `Trip` table is now the only trip. Travel trips moved in as trips (ids `tt…`), and their members moved too (`tm…`). Crew groups became trips already ENDED (`cg…`), so their members and history stay. Each moved row keeps its source in `legacyKey` (`travel:`, `group:`, `crew:`). The move runs as a migration (`20261223000100_move_trips_and_bookings`), and a test runs it on a scratch database with fixture rows and counts that nothing was lost.
- **One booking.** Reservation requests became TABLE bookings (ids `rr…`). Experiences and transfer rides became Bookables. `PENDING` is kept as a status for old rows only.
- **Suggest another time** is a decline that carries `suggestedTime`. The guest sees the time and can book it in one tap.
- **Stays** still use the old path. Spec 3 is about tables, experiences and rides, and stays have no bookable times.
- **Rides are always paid now**, because the price is fixed when you book. Any other payment choice is ignored.
- **Overbooking.** A change to availability that would overbook a time returns a warning that lists the bookings. Saving again confirms it, and bookings already made always stay.
- **Ending a trip.**
  - An active trip ends at 23:59 Jamaica time on its last day.
  - A trip that never started ends the day after its last day.
  - "End trip early": the organiser ends it for everyone. A crew member who taps it leaves the trip instead, and their own balance is refunded.
- **Keep my balance** is honoured when a trip ends or is cancelled. Nobody is refunded when a trip ends while they're still on another live trip.
- **Trip-link invites.** Whoever shares the link (`from`) is the inviter; without one, the organiser is. The invite counts as a referral only for a new account with no code and no purchase yet.
- **Notices.**
  - Booking notices go by push and inbox. Email for booking notices isn't added yet.
  - Vendors get one "Tomorrow's list" a day.
- **Door check with no signal** checks the code against the Today list the app last loaded on that phone.
- **Lists.** `/api/bookings` leaves out TABLE bookings, which `/api/reservations` lists, so the two screens don't show them twice.
- **Splitting** (shares and table splits) moves money, so it comes in Stage 9. Those 6 Spec 4 tests are still todo.
