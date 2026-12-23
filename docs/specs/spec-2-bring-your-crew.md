# ETA Spec 2: Bring Your Crew (Referrals)

Nov 28, 2026 · @Joshua

Both people win: a friend who joins with your code and spends their first US$10 through ETA gets 200 bonus points, and you get 300. It follows the Uber and Airbnb model, and it's paid only on real spending, like all points (Spec 1).

## How it works

The inviter shares a link; the friend signs up through it and gets their bonus with their first US$10 of spending; the inviter is paid at the same moment.

**The inviter**

1. Opens Profile → Bring Your Crew and sees their code (e.g. JORDAN-9D5R), their link and what each side gets.
2. Taps Share. The message leads with the friend's benefit: "Get 200 bonus points on ETA, the Jamaica app. Join with my link: eta.app/r/JORDAN-9D5R".
3. Sees each invite move along: Joined → Spent $6 of $10 → Rewarded.
4. Gets 300 points (pending for 3 days, like all points) when a friend qualifies, plus a notification.

**The friend**

1. Opens the link. The app (or website) shows "Jordan invited you: get 200 bonus points" and remembers the code on that phone, even through onboarding.
2. Signs up. The code is applied automatically; there's also a field to type a code.
3. Forgot the link? They can add a code in Profile within 7 days of signing up, as long as they haven't spent yet.
4. Spends their first US$10 from their ETA Wallet within 90 days. The Rewards hub shows the progress ("$6 of $10 to unlock 200 bonus points").
5. Gets 200 points (pending for 3 days) the moment they cross $10, plus a notification.

## Rules

A referral counts once per new person, only after real spending, and every number below is a setting ETA can change without a new build.

| Rule | Setting |
| --- | --- |
| Friend's bonus | 200 points |
| Inviter's bonus | 300 points |
| Qualifying spend | Friend's first US$10 spent from the wallet (tips not counted), in one or more payments |
| Time to qualify | 90 days from the friend's sign-up; after that the referral expires |
| Adding a code late | Within 7 days of sign-up and before any spending |
| Who can be invited | Someone who has never had an ETA account (by email, phone if added, and device) |
| Who can invite | Any account in good standing, tourist or local |
| Inviter cap | 25 rewarded referrals a year (7,500 points) |
| One code per friend | The first code applied wins and can't be changed |
| Refunds | If refunds take the friend's spend back under $10 within the 3-day pending period, both bonuses are cancelled; after that they stand |

- **Bonus points are points like any others:** they count toward tier, can be spent on rewards and Give Back, and follow Spec 1.
- **Locals inviting tourists** is encouraged: same rules, same bonuses.
- **No codes in public places:** posting codes on coupon sites is allowed, but referrals that look farmed are reviewed (see Abuse protection).

## Referral states

Every referral is in exactly one state, and only one path pays.

*Diagram: Bonuses are paid once, only after real spending (referral states · 1 path to rewarded, 3 ways out)*

Link opened\
Joined · signed up with code\
Qualified · \$10 spent\
Rewarded · 200 + 300 available\
Expired\
Held for review\
Cancelled\
Rejected\
after 3 days\
90 days, under \$10\
abuse signal\
approved\
refund undoes it\
in 3 days\
same person or device

A referral pays only once the friend spends $10; it expires after 90 days, is cancelled if refunds undo the spend in the first 3 days, and is rejected if it's the same person or device.

## Abuse protection

The main abuse is one person creating fake friends; since the friend has to spend real money, it mostly costs the abuser more than it pays, and the checks below catch the rest.

| Check | What happens |
| --- | --- |
| Inviter and friend use the same device, card or phone number | Referral rejected; both told it doesn't qualify |
| Inviting yourself (same email pattern, same person) | Referral rejected |
| The friend's account had a previous ETA account on that device | Referral rejected |
| An inviter's friends all spend just $10 at the same vendor, or one inviter gets more than 5 in a week | Bonuses held for admin review |
| The qualifying spend is refunded or charged back | Both bonuses cancelled (or taken back as in Spec 1) |
| A paused account (Spec 1 fraud rules) | Its bonuses wait until the account is cleared |

- **Value check:** at 2 cents a point, the two bonuses cost ETA $10 per new customer who spends at least $10. ETA earns about $0.50 in fees on that first $10, and much more over the trip.
- Admins see every held or rejected referral with the reason and can approve or reject it.

## What each person sees

Both sides always know where a referral stands, and every change of state sends one notification.

| Who | Where | What they see |
| --- | --- | --- |
| Inviter | Profile → Bring Your Crew | Code, link, Share button, what each side gets; a list of invites with each one's state and progress ("Maya · $6 of $10 · 18 days left"); points earned so far and invites left this year |
| Friend | Invite landing page | "Jordan invited you: get 200 bonus points", Sign up |
| Friend | Rewards hub | A progress card until they qualify: "$6 of $10 to unlock 200 bonus points · 18 days left" |
| Admin | Second app | Held and rejected referrals with reasons; approve or reject; settings for the numbers in Rules |

**Notifications**

| When | Inviter | Friend |
| --- | --- | --- |
| Friend signs up | "Maya joined with your code" | "Welcome! Spend $10 to unlock 200 bonus points" |
| 7 days before expiry, if not qualified | — | "Your 200 bonus points expire in 7 days" |
| Friend qualifies | "Maya qualified: 300 points are on the way" | "200 bonus points unlocked" |
| Points become available (3 days later) | "300 points are ready to spend" | "200 points are ready to spend" |
| Referral expires or is rejected | "Maya's invite expired" | — |

The name "Bring Your Crew" stays for referrals; the group you travel and plan with is called your trip crew (see the Trips spec).

## When things go wrong

Every odd case ends in one clear state, and nobody is ever paid twice.

| Situation | What happens |
| --- | --- |
| Friend opens the link, then installs and signs up days later | The code was saved on the phone; it's applied at sign-up for up to 30 days after opening the link |
| Friend opens two different invite links | The last link opened before sign-up wins |
| Friend types a code that doesn't exist | "We can't find that code" and sign-up continues without one |
| Friend tries to add a code after spending | Not allowed: "Codes have to be added before your first purchase" |
| Friend reaches $10 on day 91 | Referral already expired; no bonuses |
| Two payments cross $10 at the same moment | Bonuses paid once |
| Inviter has reached 25 this year | The friend still gets 200; the inviter is told they've hit the yearly limit |
| Inviter's account is closed | The friend still gets 200; the inviter gets nothing |
| Friend deletes their account before qualifying | Referral expires |
| Points rules change later (Spec 1 settings) | Bonuses already promised to someone who has signed up are honoured |

## Acceptance tests

Done when every check below runs automatically on each push and passes.

- [ ] A link applies its code at sign-up, including after onboarding and an app restart; a typed code works the same.
- [ ] A code added in Profile works within 7 days and before spending, and is refused otherwise.
- [ ] The first code applied can't be changed.
- [ ] The friend's first $10 from the wallet (several payments, tips excluded) qualifies; $9.99 doesn't.
- [ ] Qualifying pays 200 to the friend and 300 to the inviter, both pending 3 days, exactly once, even with simultaneous payments.
- [ ] A refund under $10 during the 3 days cancels both bonuses; after that they stand.
- [ ] Day 91 with no qualifying spend → Expired; no bonuses.
- [ ] Same device, card or phone → Rejected; more than 5 in a week → Held for review.
- [ ] The 26th referral in a year pays the friend but not the inviter.
- [ ] Each notification in the table is sent once, at the right moment.
- [ ] The inviter's list and the friend's progress card always match the referral's state and spend.
- [ ] Every bonus is a points ledger line linked to its referral; balances equal the ledger.

## Decisions for Joshua

All of these are settings, so they can be changed later without a new build; the suggestions are a reasonable start.

| # | Decision | Suggested | Why |
| --- | --- | --- | --- |
| 1 | Friend's bonus | 200 points (≈ $4 of rewards) | Enough to feel like a welcome gift |
| 2 | Inviter's bonus | 300 points (≈ $6) | Bigger for the person doing the work, as Uber and Airbnb do |
| 3 | Qualifying spend | $10 | About one meal and a drink in Negril |
| 4 | Days to qualify | 90 | Covers trips booked months ahead |
| 5 | Yearly cap per inviter | 25 | Rewards real sharers, limits farming |
| 6 | Points or wallet credit | Points | Wallet credit is real money ETA pays for, and adds licensing questions |
