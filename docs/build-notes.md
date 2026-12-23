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
- **Phone.** Twilio Verify with Lookup to refuse virtual numbers. A code goes by SMS; after 30 s the person can ask for WhatsApp, then a call. One account per number. Tests and local development without Twilio keys use a fake verifier whose code is 123456. The fake never runs in production: there, without the keys, phone checks are unavailable. Sending and checking a code both fail with "Phone checks aren't available yet" (503), and no phone is marked verified (`tests/launch/phone-verify-production.test.ts`). **Set the keys on Railway before launch, or nobody can verify a phone.**
- **Phone only to pay.** A verified email and an unpaused account are enough for anything free: free tickets and RSVPs, free tables, free bookings, free trips, and cancelling a split. A verified phone is needed only when money moves or points or referrals are involved: top-ups, Scan & Pay, paid tickets and tables, pay-now and deposit bookings (including reservations and packages), paying an accepted booking, a trip with a price, paying a share, Cover the rest, table splits, the balance refund, redeeming, Give Back and referrals.
  - The price is the server's own: the ticket type's `priceCents` (`checkBuyer` in `lib/event-tickets.ts`), or what the bookable says is due now (`book()` in `lib/booking.ts`). Nothing the app sends can make a paid thing free.
  - `tests/launch/phone-only-when-paying.test.ts` covers this. Test users now get a verified phone unless a test passes `phoneVerified: false`.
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
- **Splitting** (shares and table splits) moves money, so it came in Stage 9 (see below).

## Stage 5: Events and Tickets (Spec 5)

- **Ticket states.** `CONFIRMED` is Valid and `USED` is Checked in. HELD, RELEASED, REFUNDED and UNUSED are new. `CANCELLED` is kept for older rows.
- **Money is in US cents**, like the wallet. The spec's J$ prices are examples.
- **Events already selling in the app** each got one "General" ticket type at their price, with the tickets already sold counted as taken. Older multi-ticket orders stay as they are.
- **One ticket per account per event** is backed by a partial unique index (`Ticket_one_per_account`) in its own migration. Prisma can't express it, so a future `prisma migrate diff` will offer to drop it: keep it.
  - A comment above `model Ticket` in `schema.prisma` names it and says to keep it.
  - `tests/launch/ticket-index.test.ts` checks it exists after migrations run, so a migration that drops it fails the test run.
- **Holding.**
  - A place is taken with one conditional update on the type's counter (`taken`, `reserved`). In the test, 500 buyers for the last 20 places got exactly 20 holds.
  - The hold transaction waits up to 30 seconds for a database connection, so a rush queues instead of failing.
  - Free tickets are confirmed at once, with no hold.
- **Buying** still needs a verified email, a verified phone and an account that isn't paused (the existing rule). Paid tickets also need PAYMENTS_LIVE.
- **Insider early access** means Insider and Yaadie (2,000+ lifetime points).
- **QR codes.**
  - Fixed: `ETA-TK.<code>`.
  - Live: `ETA-TL.<ticket>.<30-second window>.<signature>`. The signature is HMAC-SHA256 with the ticket's own secret, so it can be checked offline.
  - The app gets the secret 24 hours before the start. Sending a ticket on gives it a new code and a new secret.
  - For live-QR events the door list carries each ticket's secret, which is what lets the door check offline.
- **Apple and Google Wallet passes aren't built.** They need an Apple Pass Type ID certificate and a Google Wallet issuer account. The ticket marks fixed QRs as `addToWallet` for when those exist.
- **Door mode offline.**
  - The phone keeps the list and checks against it.
  - It queues its scans and syncs them oldest first; syncing again is safe.
  - When two phones let the same ticket in, the first scan to reach ETA keeps it and the other shows Already used.
  - Staff can let a guest in by name (lost phone) after checking photo ID.
- **Big or small change.**
  - Big: a new date, a start moved by more than an hour, a new venue or pin, or "headliner pulled out" (the promoter ticks it).
  - Small: a start moved by an hour or less, new media, or a lineup addition.
- **Cancelling** refunds every ticket in full, including tickets already scanned (a rain-out on the night), and every table. It runs once through a conditional state update.
- **Sell back.**
  - A listed ticket stays valid until someone pays for it; then the seller gets a full refund.
  - The waitlist gets it first.
  - If nobody buys it, it ends as Unused, with no refund.
- **Waitlist offers** reserve one place (`reserved`) for 15 minutes; nobody else can take it meanwhile.
- **Tables.**
  - A table is its own ticket type with seats.
  - The owner can add people from their live trip crew.
  - The table shows on each person's ticket once they hold one.
  - A table is refunded only if the event is cancelled: Spec 5 has no other refund rule for tables.
- **Promoter payouts.**
  - Payable the first Monday at least 7 days after the event's end day, minus the 5% fee.
  - Refunded tickets never count; for a cancelled event, nothing is paid.
  - Early payouts are requested by owners and decided in the admin queue (`approve_early_payout`). Approval checks the 50% cap again against current sales.
  - The money itself moves with Stage 7 payouts.
- **Checking events.** A new event goes to IN_REVIEW and appears in the admin queue (`approve_event` / `reject_event`). Approving needs the promoter's business to be LIVE. Public lists only show LIVE events.
- **The guest list** gives free tickets by name or phone, with no account needed. They scan like any ticket and earn no points.
- **A promoter removed from ETA** has every future event cancelled with full refunds.
- **Trip cancelled** (Spec 4): each ticket follows its event's refund rule, shown in the cancel preview.

## Stage 6: Smart packages (replacing Plan My Day)

Smart packages have no spec of their own ("they get their own spec later", Spec 3). They follow only what Specs 1, 3, 4 and 7 say about them.

- **Labels drive them** (Spec 7).
  - Only LIVE businesses with labels are put in packages. A business fills a stop through whichever of its labels the guest's moods want most, and appears once per package.
  - Its best times of day (morning 5 am–12, afternoon 12–5 pm, evening 5–9 pm, late 9 pm–5 am) and its visit length are respected.
  - Labels map to stop kinds (`street_food`/`sit_down` → food, `nightlife` → drinks, `activity`/`tour` → activity, `craft` → shopping and culture, `beach`, `wellness`). Unknown labels fall back to the business's category.
  - "The guest's preferences" are the planner answers (mood, time, crew, budget, occasion).
- **Booking a package** (Specs 1 and 3).
  - Every stop with availability is its own booking through the Spec 3 engine, at its own price, rule and confirm mode, so each vendor is paid their own part when booking. On-request stops charge nothing until accepted.
  - Walk-in places and photo spots stay in the package as stops paid there with Scan & Pay.
  - A stop is booked at the nearest free time from 15 minutes before to 45 minutes after the package gets there.
  - **All or nothing:** if one stop fails, the ones already booked are cancelled in full and the package is removed.
  - Cancelling a package cancels each booking under its own rule.
- **On the plan** (Spec 4): the package is one group on its day, with its bookings and walk-in stops in order.
- **The plan screen** (`/trips/[id]/plan`) is new. Stage 4 built the plan's API but no screen. It refreshes every 15 seconds and keeps a copy on the phone for offline use.
- **Plan My Day** is renamed Smart packages in the app's text. Booking a generated option no longer charges one estimated price for the whole day; it books the package.
- **Tests:** `tests/packages/` covers these rules. They aren't a spec checklist, so `spec:status` doesn't count them. In those tests the routing server is pointed at an unreachable local address, so no coordinates leave the machine.

## Stage 7: Wallet and payments (Spec 1 money)

All of this is behind `PAYMENTS_LIVE`, which stays off. With it off, every paying route answers `COMING_SOON` and the app shows "Coming soon".

- **The money ledger** (`lib/ledger.ts`, `MoneyLine`).
  - Every movement of money is a set of lines that add up to zero, and nothing is edited in place.
  - Accounts: `wallet:<user>` (card money), `credit:<user>`, `vendor:<id>`, `eta:fees`, `eta:sales`, `eta:wipay`, `eta:payouts`, `eta:adjust`.
  - `User.walletBalance` stays, because a lot of screens read it. It is now a cache, reset to the exact sum of the lines in the same transaction, after the user's row is locked (`SELECT … FOR UPDATE`). Two payments on one wallet run one after the other.
  - The migration gives any balance from before the ledger an opening line, so every wallet adds up from day one.
- **Paying from the wallet.**
  - Every purchase (Scan & Pay, tickets, bookings, rides, packages) goes through `payFromWallet`. Every refund goes through `refundWallet`; nothing adds to `walletBalance` directly any more.
  - A purchase is split into ETA's fee and the vendor's share: 5%, or 0% for transport, or the vendor's own `Vendor.feeBps` if set. Tips go 100% to the vendor.
  - The vendor share and tip are Held for 7 days, then Available.
  - `Transaction.fees` keeps its old meaning: fees added on top for the buyer, which is always 0. ETA's cut is in `Transaction.feeCents`.
- **Scan & Pay.**
  - Amounts are typed in the currency the guest sees. JMD is converted at the day's rate, and the payment records its currency and `rateMicro`.
  - The app sends a `requestKey` per payment. `Transaction(userId, requestKey)` is unique, so a double tap or a retry returns the first payment (one payment, one set of points).
  - Everyone at the business gets the notification "Paid $45 by Jordan H.". The Get Paid screen already polls today's payments.
- **Topping up** (`lib/wallet.ts`).
  - Quick amounts or any amount from $10. Card processing (3.75%, the WiPay rate in Settings) is added on top and paid by the customer.
  - Limits: $2,000 in the wallet and $2,000 of top-ups a day. A top-up still waiting (under an hour old) counts toward both, so two at once can't get past a limit.
  - Only a confirmed top-up whose 3D Secure result is `Y` reaches the wallet. A skipped or failed 3D Secure is refused.
  - A repeated confirmation is ignored: the top-up moves from PENDING once, and the WiPay reference is unique.
  - If WiPay confirms a different amount, the top-up waits for an admin (credit what WiPay confirmed, or refuse it).
  - Three declined top-ups in a row pause top-ups for 24 hours.
- **"Top up $X and pay"** tops up exactly the shortfall; the $10 minimum doesn't apply to it. The pay code is checked when the top-up starts, because it expires in 60 seconds, and the payment is saved on the top-up.
  - If WiPay confirms within 10 minutes (the customer is still at the counter), the payment completes straight away.
  - Later than that (the app was closed), the money lands but nothing is paid, and the customer is told to pay again.
  - The spec gives both behaviours; the 10-minute line is my reading of where one ends and the other begins.
- **Getting money back.**
  - The leftover goes back newest top-up first, never more than each top-up. ETA credit is never refunded to a card.
  - Money from before the ledger, with no top-up behind it, goes by bank transfer and shows in the admin queue.
  - A top-up older than WiPay's card refund window (assumed 120 days; see the `// WIPAY:` note) also goes by bank transfer, and the customer is told.
  - A card refund WiPay refuses is marked FAILED. The admin queue lets an admin send it again, or mark it as sent by hand.
- **Held back.** Two kinds of money are held back from a leftover refund:
  - A booking waiting for the vendor's answer that will charge pay-now or a deposit when accepted.
  - A payment with an open "Report a problem".
  - When a trip-end or cancel refund holds money, the person is marked `leftoverPending`. The rest goes out when the vendor accepts or declines, when the problem is resolved, or at the latest on the next cron run.
- **A refund after the trip is over goes straight to the card.** "Over" means: a visitor whose trips have all ended or been cancelled and who isn't keeping a balance. A local's refund stays in the wallet.
- **Refunds.**
  - The vendor share, tip and ETA's fee are reversed in proportion to what's left of each part of the payment. ETA earns nothing on a refunded sale.
  - The part paid with credit goes back to credit.
  - Refunds after a payout take the vendor balance below zero, and the next sales fill it first.
- **ETA credit** doesn't expire at launch. The spec says it "may expire", and nothing set an expiry.
- **Chargebacks.** WiPay's chargeback notice isn't confirmed (see the `// WIPAY:` note), so for now an admin records a chargeback from the queue.
  - The disputed amount comes out of the wallet if it's still there, and the account is paused and flagged.
  - The pause is the existing Spec 6 pause, which also stops paying. Stage 8 separates out the Spec 1 "redeeming paused" state.
- **Report a problem** is on each payment receipt. It goes to the business's owners and managers first, and to the admin queue if nobody answers in 48 hours.
- **Payouts** (`lib/payouts.ts`).
  - Every Monday (Jamaica time), each vendor with at least J$2,000 Available (converted at the day's rate) gets a PENDING payout, less any payout still waiting.
  - A vendor without bank details, or inside the hold after a bank change, is left out and their balance waits.
  - An admin marks a payout paid with the bank reference. That writes the payout line, which takes the balance to zero, and the statement: sales, tips, ETA fees, refunds, payout and reference, which add up.
- **Reconciliation** runs daily for the day before. It compares ETA's confirmed top-ups and sent card refunds with WiPay's report, to the cent. A mismatch notifies and emails the admins and appears in the queue.
- **Cron.** The scheduler should call `/api/cron/reminders` every 5 minutes, not 15, so the 11:59 pm leftover refund goes out within 5 minutes.
- **WiPay adapter** (`lib/wipay.ts`).
  - Test mode is the default. Its confirmations are signed, so forged ones are refused exactly like real ones.
  - Live mode is `WIPAY_MODE=live` (hosted checkout). The `// WIPAY:` notes mark what must be confirmed with WiPay before going live.
  - `/wallet/test-checkout` is the test mode's card page. Its route refuses to run outside test mode.
- **Points on payments** are still credited straight away. Stage 8 moves them to "pending for 3 days" and adds the Spec 1 points rules.
- **New screens:**
  - `/wallet`: balance, top up, keep or refund my balance, and the last refund shown as "Refund sent" with its date.
  - "Top up $X and pay" in Scan & Pay, and "Report a problem" on receipts.
  - The business Money screen: balance Held and Available, payouts and statements.
  - The admin queue's money section: payouts to mark paid, card refunds to retry, top-ups to review, problems, reconciliation mismatches. Events to check and early payouts are now shown there too (Stage 5 had them in the API only).
- **Tests:**
  - Test wallets are funded through `setWallet()`, which makes a confirmed test top-up, so the ledger always adds up.
  - Two older tests now use real wallet payments.
  - `ledgerAddsUp()` checks that every wallet matches its lines and that the lines add up to zero.

## Stage 8: Points (Spec 1) and Bring Your Crew (Spec 2)

- **One way points move.** `lib/points-ledger.ts` writes every earn, spend, take-back, return and expiry as a PointsLedger line. `User.points` (available now) and `User.lifetimePoints` (tier) are caches, reset from the lines after every change. A cron step refreshes users whose pending points matured.
- **Opening balances.** Migration `20261227000100_points_opening` writes each existing user's balance as an `opening` line (available) and an `opening_lifetime` line (tier only), so the caches match the ledger from day one.
- **Only wallet spending earns.**
  - `payFromWallet` earns for Scan & Pay, bookings, tickets and packages: 2 points per US$1 of card money, with tips and ETA credit left out and fractions dropped. Earns are pending for 3 days.
  - Visits, streaks, reviews, story tags, quests, photo spots, secret spots and challenges no longer earn. Their code paths stay for badges and stamps, but `earn()` credits nothing for those reasons.
  - Referrals no longer pay on a first visit: `rewardReferralOnFirstVisit` is gone.
- **Boosts.** Quiet hours, rainy day and birthday (Explorer and up) each double the points. When more than one applies, only one counts. The extra points are a separate ledger line naming the boost.
- **Limits.** Above 2,000 points from one payment or 5,000 a day, the extra isn't added and the account is flagged `points_limit`.
- **Refund take-back is in proportion to the payment total, tip included.** Refunding $55 of a $110 payment ($100 plus a $10 tip) takes back half the points. If the points are still pending, the take-back line carries the same date, so the pending points are cancelled. Otherwise the balance can go below zero, and redeeming is refused until it's positive again.
- **Tier drops** happen only through refunds. When one does, the customer gets "Your status is now X" with the reason, and `tierSeen` is lowered so the next tier-up moment shows again.
- **12-month expiry.** If an account has no earn, spend or gift for 12 months, its available points expire in one `expire` line, with a notice. Lifetime points and tier are kept. It runs in the cron.
- **Redeem and Give Back pause.** Spec 1's "redeeming paused" is a separate field, `User.redeemPausedAt`, from the Spec 6 account pause. A paused account can still pay and earn. These all set it, through `flagAccount`:
  - new_account_burst;
  - round_amounts;
  - card_declines (top-ups are also paused for 24 hours);
  - chargeback (this replaces Stage 7's full account pause);
  - points_limit.

  The admin action `unpause_account` clears both pauses, closes the alerts, and pays any Bring Your Crew bonuses that were waiting on that account.
- **"Again and again" round amounts** means 4 or more payments that are whole multiples of US$10, to the same vendor, within 7 days.
- **Vouchers.**
  - The customer can cancel an unused voucher at `POST /api/rewards/redemptions/[code]/cancel`, and the points come straight back.
  - Expired vouchers give their points back from the cron, with a notice.
  - Both returns are one `return` line keyed to the voucher, so the points come back exactly once.
  - Cancelled vouchers don't count toward a reward's caps.
- **Give Back** needs at least 10 available points. Pending points can't be given.
- **Rewards hub** shows the available points and the pending points with when they're ready ("120 pending, ready Dec 3"). Until the friend qualifies, the Bring Your Crew progress card shows too.
- **Bring Your Crew** (`lib/referrals.ts`).
  - **States:** JOINED, QUALIFIED, REWARDED, EXPIRED, HELD, CANCELLED and REJECTED. Old PENDING rows became JOINED, with 90 days from sign-up.
  - **Joining:** the remembered link or typed code at sign-up (`/api/account/claim`), a code added in Profile (`POST /api/referrals`), or a trip link. All three follow the same rules.
  - **Qualifying** happens inside the payment's transaction, under a row lock on the referral, so simultaneous payments pay once. Both bonuses are pending for 3 days. After the 3 days, the cron moves the referral to REWARDED and sends "ready to spend".
  - **Bonuses keep their amounts.** The amounts promised when the friend joined are stored on the referral and honoured if the settings change later.
  - **Refunds:** if refunds take the friend's spend under $10 inside the 3 days, the referral is Cancelled and two negative lines cancel both pending bonuses. After the 3 days, the bonuses stand.
  - **Rejected** for any of these, checked when the friend joins and again when they qualify (a card or phone can be added later):
    - same device (a shared session device id);
    - a previous account on the friend's device;
    - the same card (the top-up's `cardRef`);
    - the same phone number;
    - inviting yourself (emails that match once `+tags` and dots are removed).

    Phone numbers are already unique per account, so the phone check compares every number on each account (phone and WhatsApp), digits only.
  - **Held for review:**
    - more than 5 qualified for one inviter in 7 days;
    - this friend and at least 2 earlier friends of the same inviter each paid only one vendor, the same one;
    - either account is paused.

    Admins approve or reject with `approve_referral` / `reject_referral`.
  - **Inviter cap:** past 25 paid referrals in 12 months, or if the inviter's account is closed, the friend still gets 200 and the inviter gets nothing. A capped inviter is told they've reached the yearly limit.
  - **Notifications** follow the Spec 2 table, each with a once-key. Scan & Pay sends the "qualified" notices at once. For bookings, tickets and packages, the 5-minute cron sends them.
  - **Expired or rejected:** the inviter is told "Maya's invite expired". When a referral is rejected, the friend is also told "This invite doesn't qualify", as the abuse table says.
  - **Invite landing page** `/r/[code]`: "Jordan invited you: get 200 bonus points", and Sign up. It remembers the code on the phone for 30 days, and the last link opened wins.
  - **Sign-up** has an optional "Friend's code" field.
  - **Profile → Bring Your Crew:**
    - the share message leads with the friend's benefit and uses the `/r/` link;
    - each invite shows "Maya · $6 of $10 · 18 days left" or its state;
    - it shows invites left this year;
    - there's an "Add a code" field.
- **Tests:**
  - Older tests that read `points` right after paying now read `lifetimePoints`, because new points are pending.
  - Tests that set tiers now write `opening_lifetime` lines instead of setting the cache.

## Stage 9: Paid extras

Pay-now and deposit bookings, paid tickets and promoter payouts already landed with Stages 4, 5 and 7, all paid from the wallet behind PAYMENTS_LIVE. This stage adds splitting (Spec 4) and the rest of the vendor's Money screen (Spec 7).

- **Split with crew** (`lib/splits.ts`, `POST /api/bookings/split`, the "Split with crew" choice in the Reserve sheet, and `/bookings/[id]/share`).
  - **Which bookings:** only pay-now bookings that confirm straight away can be split. On-request bookings take no money until the vendor accepts, so "the booker's share is paid at once and holds the places" can't apply to them.
  - **Who:** the shares are only with people on the booker's trip that day.
  - **How much:** shares are even, or by amount. An even split gives any odd cents to the booker. The shares must add up exactly to the price.
  - **The booker's share** is paid in the same transaction that makes the booking. Each other share is paid from its payer's own wallet, straight to the vendor, and earns that payer's points.
  - **Time to pay:** shares are due within 2 hours, or by 1 hour before the start if that's sooner (settings `splitShareHours` and `splitShareMinBeforeStartHours`).
  - **When time's up:** the booker is asked once, naming who didn't pay. Then:
    - **Cover the rest** charges the booker's own wallet for what's unpaid, as a COVER share.
    - **Cancel** refunds every paid share in full to the wallet it came from, whatever the cancellation rule.
    - **No choice by the start time:** the booking is cancelled the same way. That's the simplest end state, and nobody's money is kept.
  - **Leaving with a share due:** someone who leaves or is removed from the trip has their unpaid shares cancelled, and the booker gets the same choice.
  - **Cancelling a split booking later** follows the booking's rule. Each paid share gets the same part back, to its own wallet.
- **Splitting at the table** (`lib/table-split.ts`, "Split the bill" in Scan & Pay, and `/pay/split/[id]`, a page the person who started shares with the table).
  - Everyone who scans the same bill joins the same split.
  - **Pay for what I had:**
    - This is the default when the bill's items, tax and service add up to the bill.
    - Picks are per bill line. A line tapped by several people is split evenly between them, with the odd cents to whoever tapped first.
    - Tax and service are shared in proportion to each person's items, with the remainder cents going to the largest fractions.
    - Nobody can pay until every line has been picked. Once someone has paid, the picks are fixed, so every part stays exact and every item is paid once.
  - **Enter my amount:** the default without items. A part can't go over what's left, and the bill closes at exactly zero.
  - **Split evenly:** the people chosen, with the odd cents to the first.
  - **Each person:** one part each, with their own tip on top.
  - **When it closes:** the bill is marked paid when the last part lands, and the vendor gets one "Bill paid" notice.
  - **After 20 minutes:** the person who started it pays what's left, from their own wallet, once. It runs under a per-split lock with a unique COVER part and a request key.
    - They see "Not paid: …", and the people who didn't pay are told too.
    - If their wallet is short, they're asked to top up, and the job tries again on its next run.
- **Bills** can carry tax and service charge (`taxCents`, `serviceCents`), included in the amount.
- **Refunds come out of waiting money first** (`refundLines` in `lib/ledger.ts`).
  - The vendor's refunded share and tip are taken from money still in its 7 days, soonest first. Each part is dated like the money it reduces, so nothing jumps when that date arrives.
  - Anything more comes off what's available, which is the next payout.
  - ETA's fee comes back in proportion, so all of it comes back on a full refund.
- **Money screen** (`vendorMoney`):
  - **Coming to you:** money waiting, by the day it's ready.
  - **Next payout:** what's available, and the Monday it's paid. Below J$2,000 it says so.
  - **Paid out.**
  - **This month so far.**
  - **Monthly statements**, as a PDF or a spreadsheet.

  Coming to you + Next payout + Paid out = every payment, minus ETA's net fees and refunds.
- **Monthly statements** (`lib/statements.ts`).
  - Built from the same ledger lines as the Money screen: opening balance, sales (before ETA's fee), ETA fees on their own line, tips, refunds, payouts, closing balance, and every line.
  - On the 1st (Jamaica time), the payout job saves last month's statement for every business with money lines. It emails the owners once, with the PDF and CSV attached, and notifies them in the app.
  - Past months are kept. The current month is built live.
  - The PDF is written by `lib/pdf.ts`: a plain-text PDF with no new dependency.
  - Email attachments are sent through both Resend and Postmark.
- **Bank changes** now also notify the owners in the app, along with the existing email. SMS still waits for a sender: Twilio Verify can't send free text.

## Stage 10: Final check

- **Checks:** all 7 specs pass in `npm run spec:status` (157 tests, 0 failing, 0 todo). `tsc --noEmit` is clean and `next build` succeeds.
- **Mobile walkthrough:** I ran the production build locally at 390×844 in headless Chrome (DevTools protocol), against the local `eta_dev` database only, with walkthrough users, a business, a split booking and a table split.
  - PAYMENTS_LIVE was turned on for that local server process only. It stays off everywhere else.
  - Pages walked: login, the invite page `/r/CODE`, home, explore, the vendor page, Experiences (Reserve), wallet, Scan & Pay, rewards (inviter and friend), profile (Bring Your Crew), the trip plan, trips, events, bookings, the crew share page, the table split (starter and guest), the business home and Money.
  - No page scrolled sideways, threw an error or had a failed request. The crew list for "Split with crew" came back from `/api/bookings/split`.
- **Fixed during the walkthrough:**
  - The Bring Your Crew text (Profile, home and reward history, in 4 languages) still described the old "friend's first visit" rule. It now follows Spec 2: the friend spends their first $10 and gets 200 points, the inviter gets 300.
  - The home screen's Share invite button now sends the `/r/CODE` link with the message that leads with the friend's benefit, the same as Profile.
  - A duplicate explainer line on the Profile crew card was removed.
- **Not checked by eye:** the Reserve sheet's crew chips. In the local data, the only moment on Experiences was a "Coming soon" event, so the sheet couldn't open. The crew API and the split tests cover that flow.

## Going live (2026-12-22)

- **Backup** before the deploy: `Documents/eta-backups/railway-prod-2026-12-22-pre-launch.dump` (pg_dump, custom format), on the machine that ran the launch.
- **Set on Railway** (eta-app, production):
  - `BANK_DETAILS_KEY` and a new `CRON_SECRET`, both random.
  - `PAYMENTS_LIVE=false`.
  - `NEXT_PUBLIC_SITE_URL=https://eta-app-production.up.railway.app`.
- **Cron:**
  - `eta-cron-reminders` now runs every 5 minutes and POSTs to `/api/cron/reminders` with `x-cron-secret`.
  - It and `eta-cron-sweep` read `${{eta-app.CRON_SECRET}}`.
- **Skipped at launch, still to set:**
  - `EMAIL_API_KEY`: unset, so no email goes out, including sign-in codes.
  - `EMAIL_PROVIDER` and `EMAIL_FROM`: they keep their earlier values.
  - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: unset, so Google sign-in is off.
  - Still missing:
    - `MAPBOX_GEOCODING_TOKEN`;
    - the Twilio keys (phone checks are unavailable in production without them);
    - the Apple sign-in keys;
    - the WiPay keys;
    - `EXCHANGE_RATE_URL`, which is optional because a built-in source is used.
