# ETA Spec 7: The Business App

Nov 30, 2026 · @Joshua

The second app is where every business on ETA runs its side: vendors, promoters, partner hotels and villas, and the ETA team itself. It's built for a busy counter, not an office. Most days the vendor opens it only to show the live QR and watch bookings arrive. It follows Square and Toast for getting paid, OpenTable's restaurant app for bookings, and Eventbrite Organizer for doors.

It uses the same accounts as the guest app (Spec 6), the same wallet and payouts (Spec 1), and the same booking, ticket and trip systems (Specs 3–5). It's a separate app so the guest app stays simple and staff phones show only business tools.

**What changes from today:** vendor and admin screens inside the guest app (the vendor dashboard and admin pages) move here and are removed from the guest app.

## Who Uses It

| Business type | Examples | Main tools |
| --- | --- | --- |
| Vendor | Restaurant, bar, cook shop, craft stall, tour, water sports, driver | Get paid (live QR), bookings, menu, deals, rewards |
| Promoter | Party, concert or festival organiser | Events, tickets, Door mode, sales |
| Partner property | Hotel, villa, guesthouse | Guest sign-up QR, guest perks, events for their guests |
| ETA team | Joshua and partner | Admin: approvals, reviews, fraud, support, payouts |

One business can be more than one type (a bar that also throws parties).

**Staff roles inside a business**

|  | Owner | Manager | Staff |
| --- | --- | --- | --- |
| Show the QR and take payments | Yes | Yes | Yes |
| Bookings: accept, mark arrived | Yes | Yes | Yes |
| Door mode | Yes | Yes | Yes |
| Edit listing, menu, deals, events | Yes | Yes | No |
| Refund a payment | Yes | Yes, up to a limit the owner sets | No |
| See money and payouts | Yes | Optional | No |
| Bank details, staff, closing the business | Yes | No | No |

- Each staff member signs in with their own ETA account, so every payment and refund shows who did it.
- A business can have more than one owner; any owner can remove staff at once.

## Joining ETA

A business can apply in about 10 minutes from a phone, and hears back within 7 days.

1. **Apply.** Business name, type, town, map pin, phone, opening hours, and one photo.
2. **Owner's ID.** The owner verifies their ID (Spec 6). For businesses this is required, because money is paid out to them.
3. **Getting paid.** Bank account in the business's or owner's name, and TRN. A business registration number if they have one; small vendors (a jerk stand, a craft stall) can join without one.
4. **Agreement.** The vendor agreement in plain words: the 5% fee (0% for transport), payout timing, refund rules, and conduct. Accepted with one tap and a typed name.
5. **Check.** ETA's partner calls or visits, checks the place is real and matches the photos, and approves it.
6. **Set up and go live.** A checklist: photos, labels, menu or prices, availability if they take bookings. The listing goes live when the checklist is done.

**Rules**

- Until approved, a business can set up its listing but can't be seen, paid or booked.
- Age-restricted businesses (rum bars, adult-only experiences) must mark themselves 18+ so they're shown only to adults (Spec 6).
- Drivers and tour operators also upload their licence (for example a JUTA or TPDCo licence), and it's checked before approval.
- A business that applied through a partner hotel, or was brought in by ETA's partner, shows who brought it in, for tracking.

## The Today Screen

The app opens on Today: one screen with everything that happens at the counter, in the order it's needed.

**Getting paid (the big button at the top)**

- **Show QR** fills the screen with the business's live QR (Spec 1). The guest scans it, types the amount and pays. The vendor types nothing.
- The moment the money lands, the vendor's screen turns green with a sound: **J$4,500 paid · Jordan R. · 10:42 pm**. It also lists in Today's payments, so staff can check at a glance.
- **Make a bill** (optional): the vendor enters the amount, or picks items from their menu, before showing the QR. The guest then sees the bill and only confirms. This is what lets a table pay for what they had (Spec 4).
- A counter tablet can stay on **Show QR** all day, locked so staff can't leave it.

**Bookings**

- Requests waiting for an answer sit at the top with Accept, Decline and Suggest another time (Spec 3).
- Then today's bookings in time order: name, party size, note, tier, and Paid, Deposit or Pay at the place. **Scan booking** checks a guest's booking QR (proof of payment, Spec 3).

**Events tonight**

- Promoters see tonight's events with tickets sold and checked in, and **Door mode** (Spec 5).

**Works offline**

- Today's bookings, guest lists and payment statuses stay on the phone. New payments need signal, because the money has to move; the screen says so plainly when there's none.

## The Listing

Everything guests see about the business is edited here. Most changes go live at once; a few are checked by ETA first.

| Part | What the vendor sets | Checked by ETA first |
| --- | --- | --- |
| Profile | Photos and videos, description, opening hours, price range, phone | Name and location changes only |
| Labels | Every label that fits, as many as they like (street food, sit-down, activity, nightlife, craft), best time of day, how long a visit takes, 18+ | No |
| Menu or prices | Items with prices and photos; **Dish of the day** with a short video | No |
| Bookings | Bookable times, places, party size, payment, cancellation rule (Spec 3) | No |
| Deals | Market deal tickets: what, how much off, when, how many | Yes, before the first one goes live |
| Rewards | What guests can get with points, and how many points (Spec 1) | Yes, every reward |
| Quiet-hour boost | Hours when guests earn more points (Spec 1) | No |
| Events | Promoters only (Spec 5) | Each event |

- **Labels drive smart packages:** ETA bundles nearby places by their labels, the guest's preferences and the time of day (the logged smart packages work). A business with several labels (a beach bar that's also street food and nightlife) can fill any of those spots in a package, but appears only once per package. A business without labels isn't put in packages.
- **Closed today** is one switch on Today. It hides the business from Near you now and pauses bookings (existing ones are handled as in Spec 3).
- Hours and Closed today drive "Open now" and "Open late" in the guest app, so they must be right; guests can report "It was closed".

## Money

The vendor always knows what they've earned, what's on the way and when it arrives, without doing any sums.

**The Money screen**

- **Coming to you:** money waiting out its 7 days, with the date each amount becomes ready.
- **Next payout:** the amount and the Monday it's paid (J$2,000 minimum, Spec 1).
- **Paid out:** every payout with its bank reference.
- Each payment shows the guest's first name and initial, the time, the staff member, the amount, ETA's fee and what the vendor gets.

**Refunds**

- An owner or manager can refund all or part of a payment for up to 30 days, to the guest's wallet (or card, if the trip has ended).
- A refund comes out of money still waiting first. If there isn't enough, it's taken from the next payout.
- ETA's fee is returned on a full refund.

**Statements and tax**

- A monthly statement (PDF and spreadsheet) of sales, fees, refunds and payouts, emailed on the 1st and kept in the app.
- ETA's fee is shown as a separate line, so vendors can use the statement for their own tax returns. ETA doesn't file taxes for vendors.

**Changing bank details**

- Only the owner can change them, after Face ID or passcode and an email code. The next payout is held 3 days and the owner is told by email and SMS.

## Business States

Every business is in exactly one state, and the state decides whether guests can see it, pay it or book it.

*Diagram: A business is seen, paid and booked only while Live (business states · 3 steps to Live, 3 ways out)*

Applied · Set up, not visible\
Approved · Finish the checklist\
Live · Seen, paid and booked\
Declined · Told why; can reapply\
Removed · Guests refunded, paid out\
Paused · Hidden, no new bookings\
ETA approves\
checklist done\
not approved\
rules broken or own choice\
resolved

- **Paused** happens for: 5 vendor cancellations in 30 days (Spec 3), fraud signals, repeated guest complaints, a lapsed licence, or the owner's own "Closed for a while". The owner is told why and what fixes it. Existing bookings stay unless the owner cancels them; money already earned is still paid out, unless it's under fraud review.
- **Removed** is final. Future bookings and tickets are refunded in full, and whatever is owed is paid out after 30 days, less any refunds or chargebacks.

## The ETA Team's Side

The admin side is part of the same app, shown only to ETA admin accounts. It's a work queue: everything that needs a person shows up in one list, oldest first.

| Queue | What's in it | Target time |
| --- | --- | --- |
| Applications | New businesses to check and approve (Joining ETA) | 7 days |
| Content | New deals, rewards and events; name or location changes | 1 working day |
| Bookings and payments | Guests' "Problem with this booking", refund disputes (Spec 3) | Same day |
| Fraud | Paused guest and business accounts (Spec 1 signals) | Same day |
| Referrals | Bring Your Crew invites held for review (Spec 2) | 2 working days |
| Reports | "It was closed", bad reviews, safety reports | 1 working day |

**Tools**

- Look up any guest or business: history, wallet, bookings, tickets, points, with every money movement.
- Refund, pause, unpause, remove, adjust points. Each needs a written reason and is logged with who did it.
- Payouts: see Monday's payout run before it goes, and hold a payout if needed.
- Numbers: sign-ups, active trips, money through the wallet, fees earned, top businesses, by town and by week.

**Rules**

- Admins can't move money to themselves or edit the money record directly; every change is a new, reasoned entry.
- Removing a business, or a refund over US$500, needs a second admin to approve.

## When Things Go Wrong

Every odd case ends in one clear state, and a vendor never loses money they earned or keeps money they didn't.

| Situation | What happens |
| --- | --- |
| Guest says they paid, but the vendor's screen shows nothing | The guest's receipt and the vendor's Today list read from the same record; if it isn't there, the payment didn't happen and nothing was taken |
| Vendor's phone dies at the counter | Any staff member can show the QR from their own phone; payments still go to the business |
| A staff member leaves on bad terms | The owner removes them; their sign-in stops working for the business at once |
| Vendor shows someone else's QR (a photo of another business's screen) | The QR is live and tied to one business, so the guest's screen shows the real business name before paying |
| Guest's card refunds a top-up the vendor was already paid from (chargeback) | WiPay handles the dispute; if lost, it comes out of ETA's side, not the vendor's, unless the vendor was part of the fraud |
| Refund bigger than what's waiting and the next payout | The balance goes negative and future payments cover it; ETA contacts the vendor if it stays negative for 30 days |
| Bank rejects a payout | It's held, the owner is told to fix the bank details, and it goes out on the next Monday |
| Business changes owner | The new owner applies and is checked; money earned before the change goes to the old owner |
| Two businesses in one place (a bar inside a hotel) | Each is its own business with its own QR and payouts; the hotel can be the partner property |

## Acceptance Tests

This spec is done when every check below runs automatically on each push and passes.

**Joining and states**

- [ ] A business can't be seen, paid or booked until it's Live.
- [ ] Approval needs the owner's verified ID, bank details and the accepted agreement.
- [ ] Paused hides the business and stops new bookings, while existing bookings and earned payouts continue (unless under fraud review).
- [ ] Removing a business refunds future bookings and tickets in full.

**Roles**

- [ ] Every permission in the staff roles table is enforced by the server.
- [ ] Every payment and refund records the staff member who handled it.
- [ ] A removed staff member loses access at once.

**Getting paid**

- [ ] The vendor's screen shows a payment within 3 seconds of the guest paying, with the right amount, name and time.
- [ ] Make a bill: the guest sees the bill and can't change the amount.
- [ ] A QR shows the real business name on the guest's screen before they pay.

**Money**

- [ ] Coming to you, Next payout and Paid out always add up to every payment, minus fees and refunds.
- [ ] Refunds come from waiting money first, then the next payout, and return ETA's fee on a full refund.
- [ ] Changing bank details holds the next payout 3 days and notifies the owner.
- [ ] Monthly statements match the Money screen to the cent.

**Admin**

- [ ] Every admin action needs a reason and is logged with who did it.
- [ ] Removing a business and refunds over US$500 need a second admin.
- [ ] Admin accounts can't change money records directly or pay themselves.

## Decisions For Joshua

These are settings that can be changed later; the suggestions are a reasonable start.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | How the second app is built | Its own app (PWA) on the same server and database as ETA | One set of accounts and money records; simpler than two backends |
| 2 | Who checks new businesses | Your partner, by call or visit | It fits her vendor relationships role |
| 3 | Approval time promised | 7 days | Time for your partner to call or visit |
| 4 | Small vendors without business registration | Allowed, with owner ID and TRN | Most street food and craft vendors aren't registered |
| 5 | How long a vendor can refund | 30 days | Covers late complaints |
| 6 | Second admin needed for | Removing a business, refunds over US$500 | Protects against mistakes and misuse |
| 7 | Who covers lost chargebacks | ETA, unless the vendor was involved | Vendors trust that a paid sale stays paid |
| 8 | Payout hold after bank details change | 3 days | Stops a stolen login from redirecting money |
