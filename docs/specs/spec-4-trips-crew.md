# ETA Spec 4: Trips & Crew

Nov 30, 2026 · @Joshua

One trip, one crew. A trip holds the dates, the towns, the stay and the people, and everything a person books or buys lands in it. The app has three overlapping systems today: travel trips (dates and stay), group trips (a shared plan with votes and split shares) and crew groups (location sharing). This spec turns them into one, modelled on TripIt for the timeline and Wanderlog for planning with friends. The trip also drives Home's stages and is what ends the wallet (Spec 1) and bookings (Spec 3).

**Naming:** "crew" here means the people on a trip. Inviting a friend to ETA is still Bring Your Crew (Spec 2), and a new person who signs up through a trip invite counts as a Bring Your Crew invite for the person who invited them.

## What A Trip Is

A trip is a stretch of days in Jamaica with a start, an end and the people on it.

| Part | Example | Required |
| --- | --- | --- |
| Kind | Visit (from abroad), Getaway (locals), Cruise day | Yes |
| Towns and dates | Negril Dec 12–16, then Ocho Rios Dec 16–19 | Yes, at least one town |
| Stay | Rockhouse Hotel, or a pin on the map | No |
| Arrival | Flight AA 1234 into MBJ, Dec 12, 2:15 pm | No (Visit only) |
| Crew | Jordan (organiser), Maya, Dev | Just the organiser at first |
| Plan | Each day's bookings, tickets and ideas | Fills itself |

- **One trip at a time.** A person can't be on two trips with overlapping days. Past trips are kept for the recap and history.
- **Locals** don't need a trip to use the app. They can make a Getaway (a weekend in Ocho Rios, say), which works like any other trip.
- **Without an account** a trip is saved on the phone, and it moves to the account at sign-up.
- **What it replaces:** travel trips become the trip; group trips become its plan; crew groups become its crew. Existing data is moved across once, and the old screens are removed.

## Creating A Trip

Four short steps, and only the first one is required. Everything else can be added later.

1. **Where and when.** Pick a town and dates. Add another town to split the trip ("Negril, then Ocho Rios").
2. **Where you're staying.** Search for the hotel or villa, or drop a pin. This is used for distances and the airport ride.
3. **How you're arriving.** A flight number fills in the airport and time and offers the airport ride. This step is skipped for Getaways and cruise days.
4. **Who's coming.** Share the trip link now, or later from the trip.

**Where it starts:** Home's "Planning a trip? Add your dates"; Book on anything when the person has no trip covering that day ("Add this to a trip?" with the dates filled in); or opening someone's trip link.

**Rules**

- Dates are Jamaica days; the last day ends at 11:59 pm Jamaica time.
- Trips can be up to 30 days long and start up to 6 months ahead.
- Making a trip needs no payment and earns no points.

## The Crew

The crew is everyone on the trip. Each person keeps their own wallet, points and bookings, and shares the plan.

**Inviting and joining**

- The organiser or any crew member shares the trip link (eta.app/t/CODE) by WhatsApp, text or a QR on screen.
- Opening the link shows the trip (towns, dates, who's going) and **Join**. Joining needs an account; a new account made this way counts as a Bring Your Crew invite (Spec 2).
- If the person already has a trip on overlapping days, they choose: **Join and merge** (their bookings move into this trip) or **Cancel**.
- The organiser can turn off the link or make a new one at any time. Up to 20 people per trip.

**Who can do what**

|  | Organiser | Crew |
| --- | --- | --- |
| Add ideas, vote, book for themselves | Yes | Yes |
| Book for the crew and split the cost | Yes | Yes |
| Change towns, dates or stay | Yes | Suggests; organiser approves |
| Remove someone | Yes | No |
| Cancel the trip for everyone | Yes | No |
| Hand over organiser | Yes | No |

**Leaving**

- Anyone can leave at any time. Their own bookings stay theirs and move to a trip of their own with the same dates. Shares they owe on crew bookings are handled as in Splitting Costs.
- If the organiser leaves, the role passes to the longest-standing member.

**Location sharing**

- Off by default, turned on per person, and visible only to that trip's crew.
- Works only during the trip's days, and turns itself off when the trip ends or the person leaves.

## The Plan

The plan is the trip laid out day by day. Booked things fill it in by themselves, and ideas sit beside them until someone books them.

**What's on each day**

- **Booked:** bookings (Spec 3), event tickets and rides, in time order with their code and QR. Each one shows who's on it.
- **Ideas:** places, experiences and events anyone has saved to the trip, with or without a time. They cost nothing and hold nothing.
- **Travel:** the arrival flight, moving between towns, and the last day's departure.

**Ideas and voting**

- Anyone adds an idea from any vendor, experience or event page (**Add to trip**), or from the plan itself.
- Everyone can give an idea a thumbs up. The plan shows the most-liked ideas first, with "Maya, Dev and 2 others want this".
- Booking an idea turns it into a booking on that day, for the people chosen.

**Rules**

- Booking for the crew sets the party size to the crew (it can be changed) and adds those people to the booking, so it appears on their plans too.
- A booking someone makes only for themselves shows on the crew's plan as "Jordan: Catamaran cruise" without the price.
- Changes reach the crew's phones within seconds; today's plan works offline.
- The plan replaces Plan My Day. Smart packages (logged) are added to the plan as one group of bookings.

## Splitting Costs

Each person pays their own share straight from their own wallet to the vendor, so nobody fronts money and nobody owes anyone.

**Splitting a pay-now booking**

1. The booker taps **Split with crew**, picks who's in, and sees each share (split evenly or by amount).
2. The booker's share is paid at once, and that holds the places.
3. Everyone else gets "Pay your J$4,000 share of the catamaran" and pays in one tap from their wallet (topping up if needed).
4. Shares are due within 2 hours, or 1 hour before the start if that's sooner. When the time is up, the booker chooses: **Cover the rest** or **Cancel** (full refund to everyone who paid).

**Splitting at the table**

- When paying with Scan & Pay, the payer taps **Split** before paying and shares the bill with the people at the table. Each person pays their part to the vendor from their own wallet, and the vendor sees one bill marked paid when the last part lands. There are three ways to split:
  - **Pay for what I had** (the default when the bill has items): the vendor's bill lists the items, picked from their menu in the second app. Each person taps what they ordered. A shared item, like a bottle or a platter, is split between everyone who taps it. Tax and service charge are shared in proportion to each person's items.
  - **Enter my amount** (when the bill is just a total): each person types what they owe, and everyone sees what's left until it reaches zero.
  - **Split evenly:** the total divided by the people chosen.
- Each person adds their own tip, which isn't part of the split.
- If parts are still unpaid 20 minutes after the split starts, the person who started it pays what's left and sees who didn't pay. Their crew sees it too, but no money moves between guests.
- Money is never sent from one guest's wallet to another's. This keeps ETA clear of person-to-person transfers (the e-money question in Spec 1).

**Rules**

- Points go to whoever paid each share (Spec 1).
- Each share follows the booking's cancellation rule and is refunded to the wallet it came from.
- Someone who leaves the trip after paying a share stays on that booking unless they cancel their own place under the rule.

## Trip States

Every trip is in exactly one state, and the state decides what Home shows and what happens to the money.

*Diagram: Every trip ends Ended or Cancelled, and both return the wallet (trip states · 3 steps forward, 1 way out)*

Upcoming · Home: countdown · Edit dates, invite, plan\
Active · Home: arrival, then trip · Plan, Scan & Pay, crew map\
Ended · Home: Welcome Back, recap · Wallet leftover refunded\
Cancelled · Bookings cancelled by rule · Wallet refunded at once · Home: back to browsing\
first day in Jamaica, confirmed with a tap\
11:59 pm on the last day, or End trip early\
organiser cancels

- **Upcoming → Active** needs a tap ("Landed in Montego Bay? Start your trip"). The prompt appears on the first day when the phone is in Jamaica; nothing switches silently.
- **Active → Ended** happens by itself at 11:59 pm Jamaica time on the last day, or when the person taps End trip early. At 6 pm on the last day the app asks "Still here? Extend your trip" so a late flight doesn't end it.
- A trip that was never started ends by itself the day after its last day, the same way.
- **Ended and Cancelled are final.** A trip can't be reopened; the person makes a new one.

## Changing, Ending And Cancelling

The trip's dates decide when the wallet leftover goes back (Spec 1) and what happens to bookings (Spec 3), so every change shows its money effect before it's confirmed.

**Changing dates or towns**

- The organiser changes them; crew members suggest a change and the organiser approves it. The crew is told what changed.
- Making the trip longer moves the wallet's refund date with it.
- Making it shorter lists the bookings that fall outside the new dates, each with its refund under its own rule ("Catamaran, Dec 18: J$8,000 back"). Nothing changes until the organiser confirms.

**Ending**

- At the end, each person's wallet leftover is refunded to their card at once (or kept, if they chose Keep my balance in Spec 1).
- Bookings and vouchers on later days don't exist by then, because shortening the trip has already handled them.
- Each person gets the trip recap: places visited, points earned, money given back.
- A crew member who stays longer taps **I'm staying longer**. They move to their own trip with the new end date, and the rest of the crew ends as planned.

**Cancelling**

- Only the organiser can cancel a trip. The screen first shows every booking, each person's refund under each rule, and the total.
- One tap cancels all bookings and refunds each person's wallet balance to their card at once.
- Crew members can't cancel the trip, but they can leave it (see The Crew).

## When Things Go Wrong

Every odd case ends in one clear state, and no one's money moves without them seeing it first.

| Situation | What happens |
| --- | --- |
| Flight delayed, the person is still in Jamaica after the last day | The 6 pm "Still here?" prompt extends the trip; if they miss it, the refund has already gone and they top up again |
| Two crew members change the dates at the same moment | The first change wins; the second sees the new dates and tries again |
| Someone joins a trip that has already started | They join as Active, and see the plan from today on |
| Someone opens an old or turned-off trip link | "This trip link doesn't work any more", with Make your own trip |
| Organiser deletes their account | The organiser role passes to the longest-standing member; the trip carries on |
| The last person leaves | The trip ends with no refunds owed, since each person's money went with them |
| A crew member is removed with unpaid shares | Their shares are cancelled; the booker chooses Cover the rest or Cancel |
| A person is removed from a booking that's already paid | Their share follows the cancellation rule, refunded to their wallet |
| Phone is offline when the trip ends | The server ends the trip and sends the refund; the phone catches up when it's back online |
| A local makes a Getaway in their home town | Allowed; it works like any trip, with no arrival step |

## Acceptance Tests

This spec is done when every check below runs automatically on each push and passes.

**The trip**

- [ ] A trip can't be saved without at least one town and valid dates; trips longer than 30 days or more than 6 months ahead are refused.
- [ ] A person can't be on two trips with overlapping days; joining offers Join and merge, which moves their bookings into the trip.
- [ ] A guest's trip on the phone moves to their account at sign-up.
- [ ] Existing travel trips, group trips and crew groups are moved into the new trip once, with nothing lost.

**The crew**

- [ ] A trip link joins the trip only with an account; a turned-off link refuses with the right message.
- [ ] A new account made from a trip link is recorded as a Bring Your Crew invite (Spec 2).
- [ ] Each permission in the Who can do what table is enforced by the server, not just hidden in the app.
- [ ] Leaving keeps the person's own bookings and moves them to a trip of their own.
- [ ] Location sharing is off by default, seen only by the crew, and stops when the trip ends or the person leaves.

**The plan and splitting**

- [ ] Every booking, ticket and ride lands on the right day for every person on it.
- [ ] Split shares add up exactly to the price; each share comes from its payer's wallet and earns that payer's points.
- [ ] Unpaid shares at the deadline give the booker Cover the rest or Cancel; Cancel refunds every paid share in full.
- [ ] No money ever moves from one guest's wallet to another's.
- [ ] Pay for what I had: each person is charged exactly their items, plus their even share of shared items and their proportional share of tax and service charge. Every item is paid for once, and the parts add up exactly to the bill.
- [ ] Enter my amount can't go over what's left, and the bill closes only at exactly zero.
- [ ] Parts unpaid after 20 minutes are charged to the person who started the split, once.

**States, ending and cancelling**

- [ ] Upcoming becomes Active only after a tap; Active becomes Ended at 11:59 pm Jamaica time on the last day or on End trip early.
- [ ] Ending refunds each person's wallet leftover once, unless they chose Keep my balance.
- [ ] Shortening a trip shows each affected booking's refund before confirming, and applies it exactly.
- [ ] Cancelling cancels every booking under its own rule and refunds every wallet, once each, even if tapped twice.
- [ ] Home shows the right stage for each trip state.

## Decisions For Joshua

These are settings that can be changed later; the suggestions are a reasonable start.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | Largest crew | 20 people | Covers weddings and group trips without spam invites |
| 2 | Time to pay a split share | 2 hours (or 1 hour before start) | Matches the vendor's reply time in Spec 3 |
| 3 | Split at the table with Scan & Pay | Yes, in the first release | Groups eating out is the most common split |
| 4 | Who can change dates | Organiser; crew suggests | One person owns the money effects |
| 5 | When to ask "Still here?" | 6 pm on the last day | Before the 11:59 pm refund, after most checkouts |
| 6 | Longest trip / furthest ahead | 30 days / 6 months | Covers almost every visit; longer stays make a second trip |
| 7 | Location sharing | Off by default, trip days only | Privacy first |
| 8 | Time before the person who started a table split covers what's unpaid | 20 minutes | Time for everyone at the table to pay |
