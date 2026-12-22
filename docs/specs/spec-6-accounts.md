# ETA Spec 6: Accounts

Nov 30, 2026 · @Joshua

One account per person, made in seconds, that holds their wallet, points, trips and tickets. Anyone can browse ETA without an account, and they're asked to make one only when they do something that needs it. The account then asks for more (email, then phone) only when the next thing they do needs it. It follows the patterns of Airbnb and Uber: sign in with Apple, Google or email, verify step by step, and every sign-in on a new phone is checked.

**What changes from today:** vendors and guests share one user table, with a role saying which. Under this spec everyone has a personal account. A business (vendor, promoter, partner property) is a separate business profile in the second app, and people are linked to it as owner or staff. One person can be a guest in ETA and staff at a restaurant with the same login.

## Who Uses ETA

| Who | Account | What they see |
| --- | --- | --- |
| Guest | None | Browse everything; trips and saved places are kept on the phone |
| Visitor | Personal | Trips, wallet, points, bookings, tickets; wallet leftover refunded when the trip ends |
| Local | Personal, marked "I live in Jamaica" | Home for their own town, Getaways, local deals; can keep a wallet balance and refund it any time |
| Business owner or staff | Personal, linked to a business profile | Everything above in ETA, plus the business in the second app |
| ETA team | Personal, with an admin role | The admin side of the second app |

- **Visitor or local** is asked once at sign-up ("Where do you live?") and can be changed in Settings. A local who visits another town is still a local.
- **Business access is never given through the guest app.** A business is made and checked in the second app (its own spec), and the owner adds staff there with roles: owner, manager, staff (Door mode or scanning only).
- **Admin** roles are given by ETA only, and every admin action is logged.

## Signing Up And Signing In

Signing up asks for as little as possible. Each later detail is asked for at the moment it's needed.

**Signing up**

1. **Continue with Apple**, **Continue with Google**, or **Continue with email**. With email, the person gets a 6-digit code instead of setting a password.
2. Name, and "Where do you live?" (Jamaica or another country).
3. Agree to the terms and privacy policy (one line, linked).
4. If they came from a Bring Your Crew link (Spec 2), a trip link (Spec 4) or a partner hotel's QR, it's linked automatically.

**What moves across from the phone:** a guest's trip, saved places and crew invites move into the new account straight away.

**Signing in**

- The same three buttons. An email that already has an account signs in; it never makes a second account.
- A person stays signed in for 90 days on that phone, extended each time they use it.
- **Face ID or fingerprint** guards the wallet, Scan & Pay and tickets once turned on (offered after the first top-up).

**Rules**

- One account per email, and one per phone number (Spec 1 fraud rule).
- Apple's "Hide my email" addresses are accepted, and they count as verified.
- Existing password accounts keep working; they're offered the email code the next time they sign in.

## Verifying

Each step unlocks more, and is asked for only when the person first tries something that needs it.

| Step | How | Unlocks |
| --- | --- | --- |
| None (guest) | — | Browse, save places, plan a trip on the phone |
| Email | The 6-digit sign-up code, or Apple or Google sign-in | Free bookings, free RSVPs, ideas and votes, joining a trip, reviews and stories |
| Phone | A 6-digit code by SMS or WhatsApp | Topping up the wallet, paying, earning and using points, referrals |
| ID (optional, encouraged) | Photo of a passport or ID and a selfie, checked by an ID provider in about a minute | A Verified 18+ badge, no age prompts, express entry at 18+ events, and higher wallet limits if WiPay sets any |

- **Phone is the fraud check.** One account per number, and virtual or throwaway numbers are refused where the SMS provider can tell.
- Tourists can use their home number. The code is sent by WhatsApp if SMS doesn't arrive within 30 seconds.
- Changing email or phone needs a code sent to the new one, and a notice is sent to the old one.

**Age and ID verification**

ID verification is optional, but the app encourages it wherever age matters, because it saves the person time later.

- **Where age matters:** 18+ events (Spec 5), and age-restricted places such as rum bars, bars and adult-only experiences on Home and Market.
- **Without ID verification:** these show after a one-time age check ("Are you 18 or over?" with date of birth), and the door or the vendor checks ID in person as usual.
- **With ID verification:** no age prompts, and tickets for 18+ events show **Verified 18+** with the person's photo, so door staff can wave them through without checking ID.
- **When it's offered:** the first time someone opens an 18+ event or an age-restricted place ("Verify once, skip ID checks at the door"), and once in Profile. If they tap Not now, it isn't asked again for 30 days.
- **Under 18 by date of birth or ID:** age-restricted places and 18+ events are hidden, and 18+ tickets can't be bought.
- **Privacy:** ETA keeps only the result (verified, date of birth, the photo for the badge), not the ID images, which stay with the ID provider for as long as the law requires.

## Profile And Settings

One Profile tab holds everything about the person. Settings are grouped so each one is found in two taps.

| Group | What's in it |
| --- | --- |
| You | Photo, name, home country or town, birthday (for the birthday boost), Instagram |
| Wallet and payments | Balance, cards, Keep my balance or Refund my balance, history and receipts (Spec 1) |
| Points | Tier, points, history, vouchers, Give Back (Spec 1) |
| Trips | Current and past trips, recaps (Spec 4) |
| Bring your crew | Invite link and who joined (Spec 2) |
| Notifications | On or off for each kind: bookings, tickets, crew, deals, trip tips; WhatsApp copies |
| Safety | Emergency contact, "I feel unsafe" location sharing |
| Privacy | Leaderboard, who sees my location, download my data, close account |
| Sign-in and security | Email, phone, Face ID, signed-in phones |

- **Others only see** a person's first name, last initial, photo and tier. Email, phone and spending are never shown to vendors or other guests.
- Vendors see the booking name and party size, and the phone number only on the booking day, for the booking's own contact (masked through ETA once WhatsApp is set up).

## Account States

Every account is in exactly one state, and the state decides what the person can do with money.

*Diagram: Paying needs a verified phone, and closing always refunds the wallet first (account states · 3 steps up, paused and closed)*

Guest · Browse, plan on the phone\
Email verified · Book free, RSVP, join trips\
Phone verified · Wallet, pay, earn points\
Closed · Wallet refunded first\
Paused · Can't pay or redeem\
signs up\
adds phone\
fraud signals\
review clears\
closes account, from any state

- **Paused** comes only from the fraud signals in Spec 1. The person can still browse, use free bookings and get in with tickets they already have, but can't top up, pay or redeem until ETA reviews. They're told why in plain words and how to reach support.
- **Closed** can be reached from any state. The wallet is refunded to the card first, and future bookings and tickets are cancelled under their rules (see Closing An Account).

## Security

The account holds money, so it's protected like a banking app, without making everyday use slower.

**Signing in safely**

- Email codes last 10 minutes, work once, and lock for 15 minutes after 5 wrong tries.
- Signing in on a new phone sends a notice to the person's email ("New sign-in on iPhone, Kingston") with **This wasn't me**.
- **Signed-in phones** in Settings lists each phone with its last use; each can be signed out, or all at once.

**Protecting money**

- Face ID, fingerprint or the phone's passcode is asked before: Refund my balance, sending a ticket, and changing the email or phone. Top-ups don't ask, because 3D Secure already checks each one with the guest's bank.
- After an email or phone change, refunds to a new card are held for 24 hours.
- **This wasn't me** signs out every phone, pauses the wallet and opens a support chat.

**Lost or stolen phone**

- From any other device: sign in, then **Sign out everywhere**. Tickets and the wallet stay safe in the account and appear again on the new phone.
- If they can't sign in (lost phone and email), support checks ID before unlocking the account.

## Privacy And Closing An Account

ETA keeps only what it uses, says why, and lets people take their data or leave. This needs to meet Jamaica's Data Protection Act, and GDPR for visitors from Europe; the lawyer confirms the details.

**Data**

- **Download my data** sends a file of the account, trips, bookings, tickets, payments and points within 48 hours.
- Location is used only while the app is open, except for crew location sharing and "I feel unsafe", which are turned on by the person.
- Marketing messages are off until the person turns them on. Booking, ticket and payment messages are always sent.

**Closing an account**

1. Profile → Privacy → **Close account** shows what will happen: the wallet balance refunded to the card, future bookings and tickets cancelled under their rules (with the refunds listed), and points lost.
2. Confirm with Face ID or an email code.
3. The wallet is refunded and bookings are cancelled first. The person is signed out everywhere and the account is hidden. After 30 days, name, email, phone, photo and location are wiped.

- Payment and booking records are kept, without the person's name, for as long as the law and WiPay require (usually 7 years), because vendors' payouts and taxes depend on them.
- Reviews and stories stay, shown as "Former ETA member", unless the person deletes them first.
- Signing in within the 30 days reopens the account with its points and trips; the refunded wallet stays refunded. After 30 days closing is final.

## When Things Go Wrong

Every odd case ends in one clear state, and no one loses money or access without a way back.

| Situation | What happens |
| --- | --- |
| Someone signs up with Google, then later tries email with the same address | They're signed into the same account |
| Apple "Hide my email" and their real email make two accounts | Support can merge them: wallet, points and trips move to one; the other closes |
| The SMS code never arrives | WhatsApp code after 30 seconds, then a voice call |
| Phone number already belongs to another account | "This number is on another account"; the person can sign into that one or contact support. No second account is made |
| A tourist's home number stops working after the trip | Signing in by email still works; they add a new number next time they pay |
| Someone tries to close an account during a trip with crew bookings they paid for | Shown the crew bookings first; their shares are refunded under the rules and the crew is told |
| Close account while paused for fraud | Allowed, but the wallet refund waits for the review |
| A business owner closes their personal account | Not allowed until the business is handed over or closed in the second app |
| Signed in on 10+ phones | The oldest are signed out, and the person gets a notice |
| Guest data on the phone and an existing account | Signing in merges the phone's trip into the account if the dates don't overlap; otherwise it asks |

## Acceptance Tests

This spec is done when every check below runs automatically on each push and passes.

**Signing up and in**

- [ ] Apple, Google and email sign-up each make exactly one account; the same email by another method signs into it.
- [ ] Email codes expire after 10 minutes, work once, and lock after 5 wrong tries.
- [ ] A guest's trip, saved places and invites move into the new account at sign-up.
- [ ] Bring Your Crew, trip and partner links used before sign-up are linked to the account.
- [ ] Existing password accounts still sign in.

**Verifying and access**

- [ ] Every action in the Verifying table is refused by the server until its step is done, not just hidden in the app.
- [ ] A phone number can be on only one account.
- [ ] Business and admin actions are refused for personal accounts without that link or role.
- [ ] A paused account can't top up, pay or redeem, but its tickets still scan.
- [ ] Age-restricted places and 18+ events show only after the age check or ID verification, and never to anyone under 18.
- [ ] Tickets for ID-verified people show Verified 18+ with their photo; others don't.
- [ ] Not now hides the ID prompt for 30 days.
- [ ] ETA stores the verification result, not the ID images.

**Security**

- [ ] Signing out a phone, or Sign out everywhere, stops its sessions at once.
- [ ] Face ID or the passcode is asked before each action listed under Protecting money.
- [ ] A new phone sign-in sends a notice; This wasn't me signs out everywhere and pauses the wallet.

**Privacy and closing**

- [ ] Download my data includes every kind of record listed.
- [ ] Closing refunds the wallet and cancels future bookings and tickets under their rules before anything else.
- [ ] Personal details are wiped after 30 days; payment records stay without a name.
- [ ] Others only ever see first name, last initial, photo and tier.

## Decisions For Joshua

These are settings that can be changed later; the suggestions are a reasonable start.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | Email sign-in | 6-digit code, no password | Nothing to forget; fewer support requests |
| 2 | When phone is required | Before the first top-up | Keeps sign-up quick; protects money |
| 3 | Staying signed in | 90 days, extended with use | Tourists shouldn't sign in again mid-trip |
| 4 | Face ID or passcode amount | Refunds and sending tickets; not top-ups | 3D Secure already checks top-ups; payments stay quick |
| 5 | SMS provider | Twilio Verify, with WhatsApp fallback | Works with foreign numbers |
| 6 | Time before a closed account is wiped | 30 days | Room to change their mind |
| 7 | ID checks | Optional and encouraged for age; required only if WiPay or the lawyer says so | Faster door entry is reason enough for most people |
