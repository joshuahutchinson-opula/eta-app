# ETA Spec 5: Events & Tickets

Nov 30, 2026 · @Joshua

Promoters list events in the second app, guests buy tickets from their ETA Wallet in a few taps, and the door scans a live ticket that can't be copied. Every ticket lands in the guest's trip. It follows Eventbrite and Dice: one ticket per person, named, transferable, and refunded automatically if the event is cancelled.

**What changes from today:** an event has one price and one ticket record per order, and tickets can be sent to an outside link. Under this spec an event has ticket types (early bird, general, VIP, tables), each person gets their own ticket, and every ticket is sold in the app through the wallet. A promoter can still sell elsewhere too, but ETA only promotes buying through ETA.

## What An Event Is

An event is something happening at a set time and place that people go to: a party, a concert, a festival night, a beach day with a lineup.

| Part | Example | Required |
| --- | --- | --- |
| Title and promoter | "Sunset Sessions" by Yaad Vibes | Yes |
| When | Sat Dec 13, 9 pm – 3 am | Yes, start and end |
| Where | Venue name and map pin, linked to its ETA listing if it has one | Yes |
| Media | Promo videos first (swipe through), then photos | At least one video or photo |
| Description | Lineup, dress code, age limit (18+), what's included | Yes |
| Tickets | One or more ticket types (next section) | Yes, or "Free, no ticket needed" |

**The event page**

- The hero swipes through the promo videos, then the photos.
- One main button: **Get tickets** (or **I'm going** for free events with no ticket), showing the lowest price.
- One **Add to calendar** button that asks which calendar on the phone.
- Who's going from the person's crew, and how many people are interested.

**Rules**

- Promoters must be approved by ETA before their first event goes live, and each event is checked before it's published.
- Times are Jamaica time. An event that runs past midnight belongs to the day it starts.
- 18+ events ask for a date of birth before the first ticket, and the door checks ID. Guests who verified their ID (Spec 6) skip the question, and their tickets show Verified 18+ with their photo, so the door can let them straight in.

## Ticket Types

The promoter sets up one or more ticket types per event, each with its own price, number available and sale dates.

| Type | Example | How it works |
| --- | --- | --- |
| Free RSVP | Free entry, but sign up | J$0 ticket with a QR, so the promoter knows numbers and the door can scan |
| Paid | General J$3,000 | The standard ticket |
| Early bird | J$2,000 until Dec 1 or the first 100 | Sells until a date or a count, then disappears |
| VIP | J$8,000, own entrance and bar | A higher tier with its own description |
| Table or group | Table for 6 with a bottle, J$45,000 | One person reserves and pays for the table; everyone on it buys their own entry ticket |

**Rules**

- **The price shown is the price paid.** No fees are added at checkout; ETA's fee comes out of the promoter's side (Spec 1).
- One ticket per account per event, across all ticket types. This stops bulk buying for resale.
- **Insider early access:** the promoter can let Insider and Yaadie members (Spec 1 tiers) buy before everyone else, for a set time.
- When every type is sold out, the page shows **Join the waitlist**. If a ticket comes back (refund or cancelled order), the first person on the list gets 15 minutes to buy it before it goes to the next.
- Once a ticket is sold, its type's price can't change. A promoter can add a new type or end one early.

## Buying Tickets

From Get Tickets to a ticket in hand takes under a minute.

1. **Choose.** Pick a ticket type. Each account can buy **one ticket per event**, for themselves. The ticket is held for 10 minutes, with a countdown on screen.
2. **Pay.** One tap from the wallet, topping up the shortfall if needed (Spec 1). The total is the ticket price, nothing added.
3. **Done.** The ticket is in their app straight away, and the event lands on the right day of their trip.

**Going with friends**

- **Share with crew** sends the event to the trip crew (Spec 4); each person buys their own ticket in one tap. The event page shows which crew members have tickets.
- Friends without the app sign up to buy through ETA, or buy through the promoter's other ticket channels.
- **Tables:** one person reserves the table and pays the table price (a bottle package, say), then adds the crew to it. Each person on the table still buys their own entry ticket, and the table shows on their ticket once they do.

**Rules**

- Tickets earn points like any wallet payment (Spec 1). Free RSVP tickets earn nothing.
- Buying needs an account with a verified email, and payments switched on.
- If the hold runs out before paying, the tickets go back on sale and nothing is charged.

## The Ticket And Getting In

Every ticket can be scanned in only once, so a copied ticket never gets two people in. The promoter chooses how the QR works for each event.

**The ticket**

- Shows the event, the name, the ticket type and a **QR**: fixed by default, or live (changing every 30 seconds, like Scan & Pay in Spec 1) if the promoter chooses it.
- A live QR appears from 24 hours before the start and works offline once it has loaded that day; a fixed QR is there from the moment of buying.
- Fixed QR tickets can be saved to Apple and Google Wallet; live QR tickets stay in the app.

**Live or fixed QR (the promoter chooses)**

|  | Live QR | Fixed QR (default) |
| --- | --- | --- |
| The code | Changes every 30 seconds | Stays the same until it expires |
| Expires | Doesn't need to; it's always fresh | When the event ends |
| Screenshots, printing, Apple and Google Wallet | No | Yes |
| Works without the app open | No | Yes |
| Protection against copies | A copy stops working within a minute | One scan in; a copy shows Already used at the door |
| Best for | Big events where tickets are worth reselling | One-off parties, free RSVPs, guests who aren't on their phones |

- With a fixed QR, sending a ticket to someone else makes a new code and turns off the old one at once.
- Guests are warned once: "This ticket gets one person in. Don't share a picture of it."
- Fixed is the default. The promoter can switch to live before tickets go on sale, and the app suggests it for events over 500 tickets or ones close to selling out, where resale scams happen.

**At the door**

- Door staff use the promoter's second app in **Door mode**. They can be added by the promoter with a staff login and don't see any money.
- Scanning shows a full-screen result: green **Valid · General · Maya R.**, or red **Already used 10:42 pm**, **Wrong event** or **Not valid** with the reason.
- A ticket can be scanned in once. Re-entry, if the promoter allows it, is a separate scan out and back in.
- No signal: Door mode downloads the guest list before doors open and checks offline, syncing when it's back online. Several door phones share the list, so one ticket can't get in at two entrances.
- Lost phone: staff can look the guest up by name and check photo ID.

**Sending a ticket to someone else**

- Up to 2 hours before the start, a ticket can be sent to another ETA user, who becomes its holder. The old QR stops working at once.
- Tickets can't be resold for money inside or outside the app. If a guest can't go, they use **Sell back** when the promoter allows it (see Refunds).

## Ticket States

Every ticket is in exactly one state, and each state decides what the door does and what happens to the money.

*Diagram: Only a valid ticket gets in, and only once (ticket states · 1 way in, 3 ways out)*

Held · 10 minutes to pay\
Valid · Ready to scan at the door\
Checked in · Scanned once at the door\
Released · Back on sale, no charge\
Refunded · To the wallet, at once\
Unused · Event over, not scanned\
paid\
scanned\
sent to a friend: new holder, new QR\
hold runs out\
cancelled or sold back\
event ends

- Only **Valid** tickets get in. Sending a ticket on keeps it Valid with a new holder and a new QR.
- The promoter is paid for Checked in and Unused tickets. Unused tickets aren't refunded, the same as a no-show.

## Refunds And Changes

The promoter picks a refund rule for each event, and it's shown in one line before buying. Refunds go to the wallet instantly and take back their points (Spec 1).

| Rule | Guest can get a refund |
| --- | --- |
| No refunds | Only if the event is cancelled or changes a lot |
| Up to 7 days before | Full refund until 7 days before the start |
| Up to 24 hours before | Full refund until 24 hours before the start |

**Sell back**

- If the promoter allows it, a guest who can't go taps **Sell back**. The ticket goes to the waitlist first, then back on sale at the same price.
- When someone buys it, the original guest gets a full refund. If nobody buys it, they keep the ticket.
- This replaces reselling: no one can sell a ticket for more than it cost.

**When the promoter changes or cancels**

- **Cancelled:** every ticket is refunded in full at once, automatically. Guests get a notification with other events that night.
- **Big change** (new date, new venue, or the headliner pulls out): every guest is told and can tap **Get a refund** within 7 days, whatever the refund rule. Doing nothing keeps the ticket.
- **Small change** (start time moved by an hour or less, a new photo, a lineup addition): guests are told, and no refund is offered.
- The promoter can't remove a ticket type that has been sold, or lower a ticket's place (VIP to General).

## The Promoter's Side

Promoters run everything from the second app. Nothing about an event needs ETA staff after it's approved.

**Setting up**

- Create the event, upload videos and photos, add ticket types, choose the refund rule and whether Sell back and re-entry are allowed.
- **Promo codes:** a code takes an amount or a percentage off chosen ticket types, with a use limit ("YAAD10", 100 uses).
- **Guest list:** free tickets the promoter gives out by name or phone number. They scan like any ticket and earn no points.
- **Door staff:** add staff logins that open Door mode only.

**During sales and on the night**

- Live sales by ticket type, money taken, and where buyers came from (shared links, promo codes, ETA's own pages).
- On the night: live check-in count against tickets sold, and the guest list searchable by name.

**Getting paid**

- Ticket money is held by ETA until the event has happened, because a cancelled event refunds everyone.
- After the event it follows the normal vendor payout (Spec 1): held 7 days, then paid on the next Monday, minus ETA's 5% fee.
- If the promoter cancels, ETA refunds every guest and the promoter receives nothing for that event.
- Larger promoters with a good record can ask for up to 50% of their ticket sales before the event; ETA decides case by case.

## When Things Go Wrong

Every odd case ends in one clear state, and no ticket is sold, scanned or refunded twice.

| Situation | What happens |
| --- | --- |
| 500 people try to buy the last 20 tickets at once | Exactly 20 are held; everyone else sees Sold out and Join the waitlist |
| Wallet top-up fails during checkout | No ticket is made; the hold runs out as normal |
| Guest shows a screenshot | The QR has already changed, so the scan shows Not valid; staff can look them up by name |
| Same ticket scanned at two entrances | The first scan gets in; the second shows Already used, even offline, once the phones sync |
| Guest's phone dies at the door | Staff find them by name and check photo ID |
| Guest is under 18 at an 18+ event | Turned away at the door, with no refund; the age limit was shown before buying |
| Event is rained out on the night | Treated as cancelled (full refund) unless the promoter moves it to a new date (big change) |
| A ticket was sent to someone who isn't going | The holder can send it on again, or Sell back if allowed |
| Promoter is removed from ETA | Their future events are cancelled with full refunds |
| Ticket bought, then the buyer's trip is cancelled (Spec 4) | Each ticket follows its event's refund rule, shown before the trip is cancelled |

## Acceptance Tests

This spec is done when every check below runs automatically on each push and passes.

**Selling**

- [ ] 500 buyers for the last 20 tickets: exactly 20 held, nothing charged to the rest.
- [ ] A hold that runs out puts the tickets back on sale and charges nothing.
- [ ] Early bird stops at its date or count; Insider early access lets only Insider and Yaadie buy before its time.
- [ ] An account can hold only one ticket per event, across all ticket types and orders.
- [ ] The amount taken from the wallet equals the ticket prices minus any promo code, with nothing added.
- [ ] A table reservation adds its crew to the table, and each ticket holder on it sees the table on their ticket.
- [ ] Early payouts never exceed 50% of a promoter's sales for that event.

**Getting in**

- [ ] Live QR: the code changes every 30 seconds, and a code older than 60 seconds is refused. Fixed QR: the code stops working when the event ends, or as soon as the ticket is sent on.
- [ ] A ticket checks in once; a second scan, on any door phone, shows Already used.
- [ ] Door mode works offline with the downloaded list and syncs without letting a ticket in twice.
- [ ] Sending a ticket on stops the old QR at once.
- [ ] Door staff logins can't see money or change the event.

**Refunds and payouts**

- [ ] Each refund rule refunds exactly at the right times, to the wallet, with points taken back.
- [ ] Cancelling an event refunds every ticket in full, once, even if the promoter taps twice.
- [ ] A big change offers every guest a refund for 7 days; a small change doesn't.
- [ ] Sell back refunds the original guest only when the ticket is bought again.
- [ ] The promoter is paid only after the event, 7 days later, minus 5%, and never for refunded tickets.

**Waitlist**

- [ ] A returned ticket goes to the first person on the waitlist for 15 minutes, then the next.

## Decisions For Joshua

These are settings that can be changed later; the suggestions are a reasonable start.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | Who pays ETA's fee on tickets | The promoter (5%), no fee added for guests | One clear price builds trust with tourists |
| 2 | Time to finish buying | 10 minutes | Long enough to top up the wallet |
| 3 | Tickets per person per event | 1 per account; tables reserved by one person, entry bought individually | Stops bulk buying and resale; every guest has their own account |
| 4 | Default refund rule | No refunds, with Sell back on | Normal for parties; Sell back keeps it fair |
| 5 | Refund window after a big change | 7 days | Time to rearrange plans |
| 6 | When the QR appears | 24 hours before the start | Fewer early screenshots, still easy to find |
| 7 | Paying promoters before the event | Up to 50% early for larger promoters, case by case | Protects guests if an event is cancelled |
| 8 | Outside ticket links | Allowed alongside ETA; only buying through ETA is promoted in ETA | Promoters keep their channels; ETA pushes its own |
| 9 | Default QR type for new events | Fixed; Live suggested for events over 500 tickets or close to selling out | Easiest for guests; single-scan check-in stops copies at the door |
