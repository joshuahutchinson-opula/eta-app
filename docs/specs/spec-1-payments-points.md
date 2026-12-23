# ETA Spec 1: Payments & Points

Nov 28, 2026 · @Joshua

> **Wallet only, if WiPay can provide it.** Every purchase is paid from the ETA Wallet, which customers top up by card. This only goes ahead if WiPay can run the wallet under its own licence (or a lawyer confirms ETA can hold the money). Confirm with WiPay before building.

## Principles

Every purchase in ETA is paid from the ETA Wallet, points are earned only on what's spent from it, and every cent and every point has a record that adds up. These rules decide every case this spec doesn't cover.

1. **One way to pay: the ETA Wallet.** Customers top up by card, then pay vendors, tickets, bookings and rides from the wallet in one tap. Cash at a vendor is outside ETA and earns nothing.
2. **Points follow spending, not loading.** Only money spent from the wallet earns points. Top-ups, refunds and credits earn none.
3. **Leftover money goes home fast.** The moment a trip ends or is cancelled, the leftover balance is sent back to the card it came from, automatically.
4. **Points are never cash.** They can't be withdrawn, sold or sent to another person.
5. **Every balance is the sum of its records.** Points, wallet and vendor balances are each the total of their ledger lines. Nothing is ever edited in place.
6. **Nothing looks done until it is.** A top-up shows only after WiPay confirms it; a payment only after the wallet has been charged.
7. **The vendor does almost nothing.** They keep the Get Paid screen open, and the app does the rest.
8. **Every money action can be repeated safely.** Double taps, lost connections and duplicate WiPay messages never charge, pay or refund twice.
9. **Undoing money undoes its points.** A refund takes back the points that purchase earned.
10. **Models:** festival cashless wallets (top up, tap to pay, leftover refunded after the event) and Starbucks Rewards for points and tiers.

This spec covers topping up, paying, refunds, the leftover refund, fees, vendor payouts, earning and spending points, and tiers. Referrals (Bring Your Crew), bookings, trips and events have their own specs and use the payment described here.

## ETA Wallet: topping up and getting money back

Customers load the wallet by card through WiPay, spend from it everywhere in ETA, and get whatever is left back on their card the moment their trip ends or is cancelled.

**Topping up**

- Quick amounts of US$100, $250 and $500, or any amount from $10.
- Paid through WiPay's card checkout. The money shows in the wallet only after WiPay confirms the payment.
- **Short at the counter:** if the wallet doesn't cover a payment, the app offers "Top up $18.50 and pay" in one tap. The customer goes through card checkout once, and the payment completes as soon as the top-up is confirmed.
- The wallet is kept in US dollars. JMD prices are converted at the day's rate when paying.
- Limits at launch: at most US$2,000 in the wallet and US$2,000 of top-ups a day.
- **US or Jamaican dollars:** each person chooses which currency the app shows (Profile). Amounts, limits and receipts show in that currency, with the other alongside where it helps; conversions use the day's rate.
- **3D Secure on every top-up.** The guest's bank confirms each top-up (a code or a tap in their banking app). A top-up that fails or skips 3D Secure is refused. This moves the loss from "I didn't authorise this" disputes to the card's bank, not ETA.

**Getting money back (as instant as possible)**

- **Trip ends:** at 11:59 pm Jamaica time on the trip's last day, the leftover balance is refunded automatically to the card(s) it came from. No button to press.
- **Trip cancelled:** the same refund starts the moment the trip is cancelled.
- **Keep it instead:** before the trip ends the customer can tap "Keep my balance for next time". It then stays in the wallet until they ask for it back.
- **Locals** (no trip end) and anyone keeping a balance can tap "Refund my balance" at any time; it's sent straight away.
- **Several top-ups:** the refund goes back to each card, newest top-up first, never more than that top-up was.
- **When it lands:** ETA sends the refund within minutes. The customer's bank then takes its usual time (often a few working days); the app shows "Refund sent" with the date and says so.
- **What's held back:** only money tied to something still open (an unconfirmed booking, a dispute). It's refunded as soon as that closes.
- **Too old for a card refund:** if WiPay can't refund a top-up (for example, older than WiPay's refund window), ETA arranges a bank transfer and tells the customer.

**Other rules**

- No transfers to other people and no cash withdrawals. Money only leaves the wallet by being spent in ETA or refunded to the card it came from.
- Credits ETA gives (apology, promo) are spent before card money, earn no points, may expire, and are never refunded to a card.
- Deleting the account refunds the balance first, the same way.

## Paying a vendor

The customer scans a live QR code on the vendor's screen, types the amount and pays from their wallet in one tap; both screens show it paid instantly. The vendor types nothing.

*Diagram: Every purchase comes from the wallet; a shortfall is topped up first (paying a vendor · 2 methods, 1 outcome)*

Vendor's live QR\
Customer scans\
Types amount + tip\
Wallet covers it?\
Top up the shortfall\
Charge the wallet\
Top-up confirmed?\
Nothing is paid\
Paid, instantly · Ledger lines written · Points added as pending · Receipt to the customer · Vendor screen shows it\
yes\
no\
no\
yes

A covered payment is instant; a short one tops up the difference by card first, and only a confirmed top-up lets the payment through.

**Steps**

1. **Vendor screen.** The second app's Get Paid screen shows the vendor's name and a QR code that changes every 30 seconds. Each code is signed by ETA, names the vendor and expires after 60 seconds.
2. **Scan.** The customer taps the ETA button and scans. The app checks the code is real, not expired, and that the vendor is active and set up to be paid. If not, it says why and nothing else happens.
3. **Amount.** The customer types the amount, picks a tip (none, 10%, 15%, 20% or custom), and sees the total, their wallet balance and the points they'll earn.
4. **Pay.** One tap. The wallet is checked and charged in one step, with a unique key so a double tap can't pay twice. If the wallet is short, the app offers "Top up $X and pay" (see Topping up); the payment goes through the moment that top-up is confirmed.
5. **Done.** Straight away:
   - Ledger lines are written: customer paid, ETA fee, vendor share.
   - Points are added as pending (see Earning points).
   - The customer sees a receipt in the app and by email.
   - The vendor's screen shows "Paid $45.00 by Jordan H." with a sound, and their phone gets a notification.

**Rules**

- Amounts are stored in cents. Each payment records the currency shown to the customer and the exchange rate used.
- Minimum US$1, maximum US$1,000 per payment at launch.
- A vendor can be paid only by scanning their live code. There's no "pay without scanning".

**When things go wrong**

| Situation | What happens |
| --- | --- |
| Wallet short and the top-up card is declined | Nothing is paid. The customer can try another card. No points. |
| Customer closes the app during the top-up checkout | The top-up stays pending. If WiPay confirms later, the money lands in the wallet, but the vendor payment is not made automatically; the customer is told to pay again. |
| WiPay sends the same top-up confirmation twice | The second is ignored. One top-up. |
| Vendor's screen is offline | The payment still goes through. The vendor sees it when they're back online. |
| Code expired between scan and pay | The customer is asked to scan again. |
| Top-up amount confirmed by WiPay differs from what was asked | The top-up is held for an admin to review; nothing reaches the wallet until it's resolved. |

## Other in-app payments

Tickets, booking payments, rides and packages are all paid from the wallet the same way as Scan & Pay, so they follow the same rules, fees, refunds and points.

| Paying for | Who gets the vendor share | When it's paid |
| --- | --- | --- |
| Scan & Pay at a vendor | That vendor | At the counter |
| Event ticket | The event's promoter | When buying the ticket |
| Booking or experience | The vendor running it | When booking, if the vendor asks for payment upfront; otherwise at the place with Scan & Pay |
| Ride or transfer | The driver or transport company (ETA fee 0%) | When booking the ride |
| Package | Each vendor in it, split by their part of the price | When booking the package |

Each payment records what it was for and links to it (the ticket, booking or ride). Their own specs say when they can be cancelled and how much is refunded.

## Refunds and chargebacks

A refund puts the money back in the customer's wallet instantly, takes back the points that purchase earned, and comes out of the vendor's balance. If the trip has already ended, it goes straight on to the card.

**Who can refund**

- **Vendor:** full or partial, from the payment in the second app, within 30 days of the payment.
- **ETA admin:** any payment, any time.
- **Customer:** can't refund themselves. They tap "Report a problem" on the receipt, which goes to the vendor first and to ETA if the vendor doesn't answer within 48 hours.

**Where the money goes**

- Into the ETA Wallet, instantly.
- If the trip has ended or been cancelled (and the customer isn't keeping a balance), it's sent on to the card straight away, like any leftover.

**What happens to points**

- The points that payment earned are taken back, in proportion for a partial refund (refund half, lose half).
- If the points are still pending, they're simply cancelled.
- If they were already spent, the points balance can go below zero. While it's below zero the customer can't redeem, and new points fill the gap first.
- Lifetime points drop by the same amount, so a refund can lower a tier. This is the only way a tier ever drops.

**What happens to the vendor**

- The refunded vendor share comes off their balance. If they've already been paid out, their next payout is smaller.
- ETA's fee on that payment is returned too, so ETA earns nothing on a refunded sale.

**Chargebacks** (a customer disputes a top-up with their bank)

- Chargebacks can only happen on top-ups, never on individual purchases.
- ETA takes the disputed amount out of the wallet if it's still there. If it was already spent, the account is paused and ETA reviews which purchases it paid for.
- WiPay's chargeback fee is paid by ETA, unless the review shows a vendor didn't provide what was paid for; then that purchase is refunded from the vendor's balance.

## Fees and vendor payouts

WiPay charges ETA once per top-up; each purchase is split into ETA's fee and the vendor's share, and vendors are paid their share weekly by bank transfer.

**On a $100 top-up**

- WiPay's fee (about $3.75, WiPay's rate) is paid by the customer for now, shown softly as one small "Card processing" line on the confirm screen. They pay $103.75 and get the full $100 in their wallet. ETA aims to take this fee on later.
- If the leftover is refunded, WiPay doesn't return its fee, so ETA bears that cost on unspent money.

**On a $100 purchase from the wallet** (example rate, see Decisions)

| Part | Amount | Notes |
| --- | --- | --- |
| ETA fee | $5.00 | A percentage set per vendor or category; 0% for transport |
| Vendor share | $95.00 | The rest |

Tips go 100% to the vendor, with no ETA fee.

**Vendor balance**

- Each sale adds the vendor share as *Held* for 7 days (the refund window), then it becomes *Available*.
- Refunds come off the balance. If it goes below zero, the next sales fill it first.

**Payouts**

- Every Monday, every vendor with at least J$2,000 *Available* is included in that week's payout batch.
- An ETA admin sends the bank transfers (or WiPay pays out, if it offers that) and marks each one paid with its reference.
- The vendor gets a statement: sales, tips, fees, refunds, the payout amount and the reference.
- A vendor without verified bank details can still be paid in the app; their balance waits until the details are added.

**ETA's own books**

- Customer wallet money is kept separate from ETA's own money (the way WiPay's licence requires).
- Every money line (top-up, purchase, fee, share, refund, leftover refund, payout) is a ledger entry that never changes, so the totals can always be checked against WiPay and the bank.

## Earning points

Customers earn 2 points for every US$1 they spend from their ETA Wallet, before the tip. Points show straight away as pending and become spendable 3 days later.

**The rate**

- 2 points per US$1 of the amount paid, not counting the tip. JMD payments are converted at that day's rate. Fractions are dropped ($30.75 earns 61).
- No points for: top-ups, cash at a vendor, tips, promo credit, purchases that are refunded, and anything that isn't a completed wallet payment.

**Pending, then spendable**

- New points are *Pending* for 3 days, then *Available*. Pending points show on the hub ("120 pending, ready Dec 3") but can't be spent.
- They count toward tier straight away, so the tier-up moment happens at the counter.
- A refund during those 3 days simply cancels them.

**Boosts** (the highest one applies; they don't stack)

| Boost | Multiplier | Who sets it | Rules |
| --- | --- | --- | --- |
| Quiet hours | 2× | The vendor, in the second app | Up to 4 hours a day, on chosen days |
| Rainy day | 2× | ETA admin, per town | Indoor vendors only, when rain is forecast in the next 3 hours |
| Birthday | 2× | Automatic | Explorer and above, on the birthday they set once |

**Limits**

- At most 2,000 points from one payment and 5,000 points a day per customer. Anything above is not added and the account is flagged.
- Points never expire while the customer earns or spends at least once every 12 months (see Decisions).

**What no longer earns points:** first visits, repeat visits, streaks, reviews, story tags, quests, photo spots, secret spots and challenges. These still give badges, passport stamps and progress.

## Tiers

Tier is set by lifetime points (every point ever earned, minus refunds). Spending never lowers it, and it carries over to every future trip.

| Tier | Lifetime points | About how much spent | Perks |
| --- | --- | --- | --- |
| Visitor | 0 | $0 | Earn points; vendor perks and Give Back |
| Explorer | 500 | $250 | Explorer-only rewards; double points on your birthday |
| Insider | 2,000 | $1,000 | Early access to event tickets; bigger welcome-back gift; priority when booking |
| Yaadie | 6,000 | $3,000 | Top B.O.N perks; VIP entry at partner events; gold badge vendors see at payment |

- **Going up:** the moment lifetime points pass a threshold, the next screen shows the tier-up moment once.
- **Going down:** only when refunds take lifetime points back below a threshold. The customer is told why.
- **Vendors see the tier** on their Get Paid screen next to each payment, so they can treat Yaadies well.

## Spending points

Customers spend available points on rewards that vendors create in the second app, or give them to a local cause. A reward becomes a single-use voucher the vendor scans.

**Rewards (made by vendors)**

Each reward has: name, description, photo, points cost (at least 50), how many days the voucher lasts, a daily cap, a monthly budget, a limit per person (once a day or once per trip), an optional minimum tier, who it's for (everyone or locals) and an optional link to an event.

- ETA reviews a new reward before it goes live, so the cost and wording are fair.
- **Point value rule:** a reward should be worth no more than about 2 US cents per point (a 300-point reward ≈ $6 of value). This keeps rewards below what ETA and WiPay earn per dollar, so paying money to yourself through a friendly vendor never pays off.

**Redeeming**

1. The customer taps Redeem. ETA checks, all in one step: enough available points, tier, per-person limit, daily cap, monthly budget, and that the account isn't paused.
2. Points are taken and a voucher is created with a code and QR, valid for the reward's number of days.
3. At the vendor, the vendor scans the voucher QR in the second app (or types the code). It's marked used. A voucher works once, only at that vendor.

**Cancelling and expiry**

- The customer can cancel an unused voucher at any time: points go straight back.
- A voucher that expires unused gives its points back automatically, with a notice.

**Give Back**

- Any amount from 10 available points, to a cause in the customer's town (Negril: rebuilding after Hurricane Melissa).
- ETA pays the partner organisation each month, at the same 2 cents a point (see Decisions), and the cause's progress updates.
- Giving can't be undone, and given points count toward a Give Back badge.

## Fraud and limits

Because points only come from money spent out of a wallet loaded by card, the main risks are stolen cards used for top-ups and people paying themselves through a vendor. Suspicious accounts are paused, not just reported.

| Signal | What happens |
| --- | --- |
| More than 5 payments in an hour, or $1,500 in a day, on a new account (under 14 days) | Redeeming paused until an admin checks |
| The same customer paying the same vendor round amounts again and again | Flagged for review; vendor and customer both shown to admin |
| A top-up card declined three times in a row | Top-ups paused for that account for 24 hours |
| A chargeback | Redeeming paused; the account is reviewed |
| More points than the daily limit | Extra points not added; flagged |

- A paused account can still pay and earn, but can't redeem or give until an admin clears it.
- Admins see every alert in the second app with the payments behind it, and can clear, keep paused or close the account.
- One account per email. Phone verification can be added later if fake accounts become a problem.

## What each person sees

Customers manage paying and points in the ETA app; vendors and admins do everything else in the second app.

| Who | Where | Screens |
| --- | --- | --- |
| Customer | ETA app | Wallet (balance, top up, keep or refund my balance, refund status); Scan & Pay (scan, amount, tip, pay); receipt; payment history; Rewards hub (available and pending points, tier, rewards, Give Back); My Vouchers; points history; "Report a problem" |
| Vendor | Second app | Get Paid (live QR, payments arriving with sound); today's sales; refunds; balance (held and available); payouts and statements; rewards they've made (create, pause, caps, budget, redemptions); quiet-hour boosts; scan a voucher |
| ETA admin | Second app | All top-ups, payments, refunds and leftover refunds (with any that failed to send); payout batches (send, mark paid); fee rates per vendor or category; review new rewards; rainy-day boosts per town; fraud alerts (clear, keep paused, close); Give Back causes and monthly partner payments; reconciliation against WiPay |

The customer app doesn't show Pay, rewards or the wallet as usable until payments are switched on; until then they show "Coming soon".

## Acceptance tests

The system is done when every check below runs automatically on each push and passes. WiPay's test mode is used for top-ups and card refunds.

**Wallet**

- [ ] A top-up reaches the wallet only after WiPay's confirmation; a declined card adds nothing; a repeated confirmation adds it once.
- [ ] "Top up $X and pay" tops up exactly the shortfall and completes the payment once the top-up is confirmed.
- [ ] Wallet limits ($2,000 balance, $2,000 a day) hold.
- [ ] At 11:59 pm on the trip's last day the leftover is refunded to the card automatically, within 5 minutes, and the app shows "Refund sent".
- [ ] Cancelling a trip starts the leftover refund within 5 minutes.
- [ ] "Keep my balance" stops the automatic refund; "Refund my balance" sends it straight away, for locals too.
- [ ] With several top-ups, the refund goes to each card newest first and never exceeds any top-up.
- [ ] Money tied to an open booking or dispute is held back and refunded when it closes.
- [ ] Promo credit is spent first and never refunded to a card.
- [ ] Every top-up goes through 3D Secure; one that fails or skips it adds nothing to the wallet.

**Paying**

- [ ] A live vendor code pays that vendor; an expired, altered or other vendor's code is refused.
- [ ] A covered payment completes in one step; double-tapping creates one payment and one set of points.
- [ ] The vendor's screen and notification show the payment within 5 seconds.
- [ ] Ledger: purchase = ETA fee + vendor share, to the cent, for 100 random amounts in USD and JMD.

**Points**

- [ ] $30.75 + $5 tip earns 61 pending points; nothing for the tip, cash or promo credit.
- [ ] Pending points become available after 3 days and can't be spent before.
- [ ] Quiet hours, rainy day and birthday each give 2×; two at once still give 2×.
- [ ] Per-payment (2,000) and daily (5,000) limits hold and flag the account.
- [ ] Points balance always equals the sum of the ledger, for every account, after every test.

**Refunds**

- [ ] Full and partial refunds return the right money to the right place and take back the right points.
- [ ] A refund after points are spent leaves a negative balance and blocks redeeming until positive.
- [ ] A refund that takes lifetime points below a threshold lowers the tier and tells the customer.
- [ ] The vendor's balance drops by the refunded share; a paid-out vendor's next payout is smaller.

**Spending**

- [ ] Redeem checks points, tier, per-person limit, daily cap, monthly budget and pause, and 10 simultaneous taps give at most what the limits allow.
- [ ] A voucher works once, only at its vendor, only before it expires.
- [ ] Cancelling or expiry gives the points back exactly once.
- [ ] Give Back takes exactly the amount chosen (10 or more, never more than available).

**Payouts and fraud**

- [ ] Sales stay held 7 days, then become available; the Monday batch includes every vendor with J$2,000 or more available.
- [ ] Marking a payout paid moves the balance to zero and produces the statement.
- [ ] Each fraud signal in the table pauses redeeming, and clearing it lifts the pause.
- [ ] Daily reconciliation: ETA's records match WiPay's report to the cent, or an admin is alerted.

## Decisions for Joshua

These choices change numbers in the spec; each has a suggested answer you can accept or change.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | Can WiPay run the wallet under its licence, with card refunds? | Must be yes to go ahead | Holding customers' money and refunding it is e-money |
| 2 | ETA's fee per purchase | 5% (0% transport) | Below what vendors pay card companies directly; easy to sell |
| 3 | WiPay's top-up fee | The customer, for now, shown softly | Avoids a large cost at launch; ETA aims to take it on later |
| 4 | Fee on leftover refunds | None | Refunds must feel instant and fair; ETA absorbs WiPay's lost fee |
| 5 | Minimum top-up and wallet limits | $10 minimum; $2,000 balance and $2,000 a day | Covers a big trip, limits stolen-card damage |
| 6 | When the leftover refund runs | 11:59 pm on the trip's last day | As instant as possible while the customer can still spend that day |
| 7 | Days points stay pending | 3 | Covers most refunds without feeling slow |
| 8 | Points expire after inactivity | 12 months | Keeps unused points from piling up forever |
| 9 | Value of a point for Give Back and reward rules | 2 US cents for now; finalised once vendors list rewards | Below ETA's fee per dollar, so points can't be farmed |
| 10 | Days sales are held before payout | 7 | Matches the refund window |

Also needed before building: WiPay's answer to #1, confirmation that it supports 3D Secure on every top-up, and its Jamaica rates, a lawyer's view, and the vendor agreement.
