# ETA Spec 3: Bookings

Nov 28, 2026 · @Joshua

One booking system for tables, experiences and rides: the customer books in a few taps, the vendor is told instantly and confirms in one tap (or it confirms itself), and every booking lands in the customer's trip. It replaces today's two separate systems and follows OpenTable for tables and Airbnb Experiences for activities.

## What can be booked

Three kinds of booking share one system; each vendor chooses how theirs is paid. Hotel stays and event tickets are not bookings here (stays aren't booked through ETA; tickets have their own spec).

| Kind | Example | How it's paid (vendor chooses) | Confirms |
| --- | --- | --- | --- |
| Table | Dinner for 4 at Kuyaba, 7:30 pm | Free to book; pay at the table with Scan & Pay | Instantly, or on request |
| Experience | Catamaran sunset cruise, 2 people | Pay in full now, a deposit now, or pay at the place | Instantly, or on request |
| Ride | Airport transfer MBJ → Negril | Pay in full now | Instantly |

- **Pay now / deposit** is taken from the ETA Wallet (Spec 1) the moment the booking is made, and earns points like any wallet payment.
- **Pay at the place** takes nothing upfront; the customer pays with Scan & Pay on the day, which earns the points.
- **Making a booking earns no points by itself.** Points only come from money paid (Spec 1).
- **Packages** (several stops in one booking) use this system too, one booking per stop, grouped together; they get their own spec later.

## Booking it

From tapping Book to a confirmation takes under a minute, and the customer always sees the price, the payment and the cancellation rule before confirming.

1. **Pick a time.** Book on a vendor, experience or ride shows the next available days and times, greyed out when full. Party size first (default from their trip crew).
2. **Review.** One screen shows: what, when, how many, the price (total, deposit or "pay at the place"), the cancellation rule in one line, and a note field ("birthday", "vegetarian").
3. **Confirm.** One tap. If money is due now, it comes from the wallet (topping up the shortfall if needed, Spec 1).
4. **Result.**
   - *Instant* vendors: "Confirmed" straight away.
   - *On request* vendors: "Requested · Kuyaba usually replies in 20 minutes". Nothing is taken from the wallet until the vendor accepts; the app only checks there's enough. On accept, the payment is taken. If the wallet is short by then, the guest has 1 hour (or until 1 hour before the start) to top up, or the booking lapses with nothing charged.
5. **It lands in the trip.** The booking appears on the right day of the customer's trip (Spec 4) and on Home's Your Day, with a booking code and QR.

**Rules**

- Times are always Jamaica time, shown as such.
- A customer can't book two things that overlap in time; the app warns and lets them choose.
- Booking needs an account with a verified email (Spec 1 switch) and, for pay-now bookings, payments switched on.

## Availability

Vendors set their availability once in the second app and only touch it again for exceptions; the app never sells more places than they have.

| Setting | Example | Notes |
| --- | --- | --- |
| Bookable times | Tables every 30 min, 6–10 pm; cruise at 4:30 pm daily | Repeats weekly |
| Places per time | 6 tables of up to 4; 30 seats on the cruise | Tables count tables, experiences count people |
| Party size | 1–8 | Larger groups: "Message the vendor" |
| Book ahead | At least 2 hours before; as far ahead as the vendor chooses |  |
| Confirm mode | Instant, or on request | On request = vendor accepts each one |
| Payment | Free / pay now / deposit (%) / pay at the place | Per experience or table type |
| Cancellation rule | Flexible, Standard or Strict | See Cancelling |
| Closed days | Christmas Day; "closed today" switch | Pauses new bookings; existing ones handled as vendor cancellations |

- **Capacity is checked when booking, inside one step**, so two people can't take the last place at the same moment.
- Places held by unpaid or unanswered requests count as taken until they're declined or expire.
- A vendor with no availability set can't be booked; their page shows "Call" or "Message" instead.

## Booking states

Every booking is in exactly one state, and each state decides what happens to the money.

*Diagram: Every booking ends in exactly one state (booking states · 1 path to completed, 3 ways out)*

Book\
Requested · money held\
Confirmed · in the trip\
Completed · vendor paid out\
Declined · full refund\
Cancelled · refund by rule\
No-show · no refund if paid\
instant confirm\
on request\
accepted\
paid here, QR or Arrived\
no reply in 2 h

Only a Completed booking pays the vendor; Declined always refunds in full, Cancelled follows the cancellation rule, and a No-show keeps what was paid. A free booking nobody marks closes as Unconfirmed at midnight, with no penalty.

## The vendor's side

A vendor on Instant confirm does nothing until the guest arrives; the app completes most bookings by itself when the guest pays.

**When a booking comes in**

- The second app rings and shows it at the top of Today: name, time, party size, note, tier badge, and whether it's paid.
- The vendor also gets a push notification and a WhatsApp message (once Meta approval is in), so they see it even with the app closed.
- *On request* bookings show **Accept**, **Decline** and **Suggest another time**. No answer within 2 hours (or 1 hour before the start, whichever comes first) declines it automatically; nothing was charged.

**On the day**

- The Today list shows every booking in time order with a "here" button.
- **The booking completes itself** when the guest pays this vendor with Scan & Pay that day, or the vendor scans the guest's booking QR. No other action needed.
- If neither happens, the vendor can tap **Arrived** or **No-show** until midnight. Untouched bookings close as *Completed* at midnight if they were paid in full, or *Unconfirmed* if not (no penalty either way).

**Proof of payment (no arguments at the door)**

The guest never has to prove anything. ETA holds the money, so the vendor's own app is the record, not the guest's screen.

- **Before they arrive:** the vendor's Today list already shows each booking as *Paid in full*, *Deposit paid · J$4,000 due* or *Pay at the place · J$8,000*.
- **At the door, one tap:** the guest opens the booking and taps **Show vendor**. The screen goes full brightness with the booking QR, the vendor's name, a big status ("Paid in full · 2 people") and a moving live clock, so an old screenshot is easy to spot.
- **The vendor scans it** (or types the 6-letter booking code, or taps the guest's name in Today). Their app checks with ETA live and shows a full-screen green **PAID · J$16,000 · Jordan + 1**, or amber **Collect J$4,000** for a balance. The scan also completes the booking.
- **Balance due:** the guest pays it with Scan & Pay on the spot; both phones show Paid in full within seconds.
- **Paying twice is blocked:** if a guest starts Scan & Pay at a vendor where their booking is already paid in full, the app stops them: "You've already paid J$16,000 for this booking."
- **No signal:** the vendor app keeps today's bookings and their payment status on the phone, so the check still works offline.
- **Still disagreeing:** either side taps **Problem with this booking** and ETA settles it from the payment record. ETA pays the vendor for every completed booking, so there's never a reason to ask the guest for cash.

**Cancelling as a vendor**

- Allowed any time (weather, safety, emergencies). The guest gets a full refund and a notification with an apology and nearby alternatives.
- 5 vendor cancellations in 30 days pauses new bookings until ETA reviews.

## Cancelling, changing and no-shows

Each bookable item has one of three cancellation rules, shown in one line before booking; refunds go to the wallet instantly and take back their points (Spec 1).

| Rule | Full refund if cancelled | Half refund if cancelled | No refund |
| --- | --- | --- | --- |
| Flexible | 24 h or more before | — | Under 24 h |
| Standard | 48 h or more before | 24–48 h before | Under 24 h |
| Strict | — | 7 days or more before | Under 7 days |

- **Free bookings** (tables, pay at the place) can be cancelled any time with no charge.
- **Changing time or party size** is free while a full refund would still apply. After that, the customer cancels under the rule and books again. Changes need a free place at the new time.
- **Cancelled by the vendor, declined, or no reply:** always a full refund.
- **Weather:** if the vendor cancels for weather, full refund. If the customer cancels during an official storm warning for that town, full refund too.
- **No-shows:** on paid bookings the rule applies (usually no refund). On free bookings there's no charge, but after 2 no-shows in 90 days the customer must pay a deposit to book tables or pay-at-the-place experiences.
- **Trip cancelled** (Spec 4): the customer chooses to cancel all its bookings in one step, each under its own rule, with the total refund shown first.

## Reminders and notifications

Every booking sends the same short sequence, so neither side is ever surprised.

| When | Customer | Vendor |
| --- | --- | --- |
| Booked (instant) | "Confirmed: Kuyaba, Sat 7:30 pm, 4 people" + calendar button | "New booking: Jordan, 4 people, Sat 7:30 pm" |
| Requested | "Request sent to Kuyaba" | "New request: accept or decline" (repeated after 30 min if unanswered) |
| Accepted / declined / no reply | "Confirmed" / "Declined, refund sent, here are similar places" | — |
| 24 h before | "Tomorrow 7:30 pm at Kuyaba" + change or cancel | Tomorrow's list |
| 2 h before | "In 2 hours" + directions and travel time | — |
| Changed or cancelled by either side | What changed, any refund | What changed |
| After completing | "How was Kuyaba?" review prompt (Spec 1: no points) | — |

- Notifications go by push first, then email; WhatsApp is added for vendors once approved.
- Calendar: one Add To Calendar button that asks which calendar on the phone.

## When things go wrong

Every odd case ends in one clear state, and money is never charged or refunded twice.

| Situation | What happens |
| --- | --- |
| Two people book the last place at the same moment | One gets it; the other sees "Just taken" and the next free times, and nothing is charged |
| Wallet top-up for a pay-now booking fails | No booking is made; the place isn't held |
| Vendor changes availability after bookings exist | Existing bookings stay; the vendor is warned if a change would overbook |
| Vendor closes for the day with bookings | Treated as vendor cancellations: full refunds, apology, alternatives |
| Customer double-taps Confirm | One booking |
| Customer arrives late | Up to the vendor: Arrived as normal, or No-show after 30 minutes |
| Customer pays the vendor more or less than the booking price with Scan & Pay | The booking still completes; the payment is what counts for points |
| A paid booking's vendor never marks anything and the guest never pays there | Completed at midnight; the guest can report a problem within 7 days for a refund review |
| Customer's account is paused (Spec 1) | They can't make new pay-now bookings; existing ones stand |
| Vendor is removed from ETA | Future bookings are cancelled with full refunds |
| Vendor says a paid guest hasn't paid | Scanning shows the payment from ETA; if they still disagree, Problem with this booking goes to ETA, which holds the money |
| Guest shows a screenshot or someone else's booking | The scan shows "Not valid" with the reason; the vendor can check by name in Today |

## Acceptance tests

Done when every check below runs automatically on each push and passes.

**Booking**

- [ ] Only times with free places are offered; full times are greyed out.
- [ ] 10 people booking the last place at once: exactly one booking, nothing charged to the others.
- [ ] Pay-now and deposit bookings take exactly the right amount from the wallet; pay-at-the-place takes nothing.
- [ ] A failed top-up makes no booking and holds no place.
- [ ] Overlapping bookings for the same customer are warned about.
- [ ] Every booking appears in the right trip day and on Your Day with its code and QR.

**Confirming**

- [ ] Instant vendors confirm and charge immediately; on-request bookings charge nothing until the vendor accepts.
- [ ] Accept, Decline and Suggest another time each move the booking to the right state and notify the customer.
- [ ] No reply in 2 hours (or 1 hour before start) declines with nothing charged.

**On the day**

- [ ] Scan & Pay at that vendor that day, or scanning the booking QR, completes the booking once.
- [ ] Arrived and No-show work until midnight; untouched bookings close as Completed (paid) or Unconfirmed (free) at midnight.
- [ ] 2 no-shows in 90 days require a deposit for free bookings.

**Proof of payment**

- [ ] Scanning a booking QR shows the vendor the true status from ETA (paid in full, deposit plus balance, or pay at the place) within 2 seconds.
- [ ] A QR for a cancelled booking, another vendor or another day shows "Not valid" with the reason.
- [ ] The booking code and tapping the name in Today give the same result as scanning.
- [ ] Scan & Pay for a booking already paid in full is stopped before any money moves.
- [ ] Paying a balance updates both phones to Paid in full.
- [ ] With no signal, the vendor app shows the right status for today's bookings.

**Cancelling and changing**

- [ ] Each rule (Flexible, Standard, Strict) refunds exactly the right share at the right times, to the wallet, with points taken back.
- [ ] Vendor cancellations, declines and no replies always refund in full.
- [ ] Changes are free only while a full refund applies, and only into a free place.
- [ ] Cancelling a trip cancels its bookings each under its own rule.

**Notifications**

- [ ] Each notification in the table is sent once, at the right time, to the right person.
- [ ] Reminders respect Jamaica time and skip bookings already cancelled.

## Decisions for Joshua

These are settings and can be changed later; the suggestions are a reasonable start.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | Time a vendor has to answer a request | 2 hours (or 1 hour before start) | Long enough for a busy kitchen; short enough for a tourist's plans |
| 2 | Minimum time to book ahead | 2 hours | Gives the vendor time to prepare |
| 3 | Furthest ahead to book | Set by each vendor | Vendors know their own planning; a tour may open bookings a year out |
| 4 | Default cancellation rule | Standard | Fair to both sides; vendors can choose another |
| 5 | No-shows before a deposit is required | 2 in 90 days | Protects vendors without punishing one mistake |
| 6 | Vendor cancellations before a pause | 5 in 30 days | Keeps vendors reliable |
| 7 | ETA fee on deposits and pay-now bookings | Same as Spec 1 (5%) | One simple fee everywhere |
