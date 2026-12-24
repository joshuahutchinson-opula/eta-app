# ETA Business: Experience Plan

Dec 24, 2026 · @Joshua

This is the full plan for ETA’s business side, and for how both sides work on the web. Every screen is mocked up in **[ETA: Business and Web Redesign](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS)**: 73 screens on seven pages (business phone, business web, four guest web pages, shared parts). They share one stylesheet, one phone tab bar and one web sidebar, so a change to a shared part changes every screen. That’s what keeps them from drifting apart.

The mock-ups follow Specs 3, 4, 5 and 7 and your final decisions. Where I made a call the specs didn’t cover, it’s listed under Decisions.

## Design Principles

Every screen on both sides of ETA, phone and web, is checked against these seven rules. They’re what keeps it one product instead of screens made in silos.

1. **One product, one look.** The business side uses the guest app’s exact design: light grey background, white cards, rum red for the one main action, gold for money and highlights, Inter type, and the same corner radii and spacing. Nothing on the business side is styled on its own.
2. **One main action per screen.** Each screen has a single rum-red button for the thing people come to do. Everything else is quieter: a grey fill, an outline or plain text.
3. **Built for the counter, not the office.** Big touch targets (at least 44 px, mostly 52–58), high contrast that holds up in sunlight, one-handed reach, and nothing that needs typing when a tap will do. Money and status read from arm’s length.
4. **Status is always a word, never only a colour.** “Paid”, “J$2,000 due”, “Pay here” and “Let in” are written out, so they work for colour-blind staff and in glare.
5. **Web is a full app, not a stretched phone.** The same features and words, laid out for a big screen: a sidebar instead of tabs, several panels side by side, tables where people compare rows, and keyboard shortcuts. Every flow can be finished on either.
6. **Ask for things when they’re needed.** Joining asks one question at a time. ID, bank details and the agreement come only when the business needs to get paid. Empty screens explain what to do next.
7. **Calm in a rush.** One sound and colour for success, one for a problem, and nothing that moves unless it means something. Every money screen says when the money arrives.

## One App, Two Account Types

ETA stays one app, on phones and as a website, like Airbnb’s guest and hosting modes.

- **Everyone signs in the same way** with one ETA account (Spec 6). The account can hold a guest side, a business side, or both.
- **Switching:** someone with a business sees a red pill with the business name at the top of their screens. Tapping it switches sides: on a phone it slides the business side in; on the web it’s in the sidebar’s footer. The app remembers which side they were on last.
- **Staff** (manager or staff role) open straight into the business side and see only what their role allows. Their guest side is still there through the switch.
- **Several businesses:** the switch shows a list to pick from (a bar and its party brand, say).
- **ETA admins** get a third side, Admin, which works best on the web and is also usable on a phone.
- **Promoters** see Events as a main section; other businesses see it only if they run events.

|  | Owner | Manager | Staff |
| --- | --- | --- | --- |
| Get paid, Make a bill | Yes | Yes | Yes |
| Answer and manage bookings | Yes | Yes | Yes |
| Door mode | Yes | Yes | Yes |
| Edit listing, availability, deals, events | Yes | Yes | No |
| Refunds | Yes | Up to a set amount | No |
| Money and payouts | Yes | If allowed | Today’s takings only |
| Team, bank details, close business | Yes | No | No |

## Navigation Map

The phone and web have the same sections, with the same names, in the same order. Only the layout changes.

| Section | Phone | Web | What’s in it |
| --- | --- | --- | --- |
| Today | Tab 1 | Sidebar 1 | Get paid, takings, requests waiting, today’s bookings |
| Calendar | Tab 2 | Sidebar 2 (week grid) | Bookings, requests, events, blocked time, booking settings |
| Events | Menu | Sidebar 3 | Promoters’ events, sales, Door mode |
| Listing | Tab 3 | Sidebar 4 (editor + live preview) | Photos, about, labels, menu, Dish of the Day |
| Deals and rewards | Inside Listing and Menu | Sidebar 5 | Deals and points rewards, with ETA review status |
| Money | Tab 4 | Sidebar 6 | Next payout, coming to you, payments, refunds, statements |
| Team | Menu | Sidebar 7 | People, roles, invites |
| Settings, Help | Menu | Sidebar 8 | Notifications, sounds, language, support chat |
| Switch account | Menu and the red pill on Today | Sidebar footer | Guest side, other businesses, Admin |

- **Phone:** five tabs (Today, Calendar, Listing, Money, Menu). Five is the most people can hit without looking. Events lives in Menu and in Calendar, so promoters reach it in one tap from either.
- **Web:** a fixed sidebar, a page title with the page’s main action at top right, and panels side by side. List pages open details in a panel on the right instead of a new page, as Gmail and Linear do.
- **Full-screen moments** (Show QR, Paid, Door mode) have no tabs or sidebar on either, so nothing gets tapped by mistake at the counter.

## Guest Web: One Site

The guest web has two parts: the public website, and the web app for signed-in members. Every screen is on the canvas’s four Guest web pages.

- **Two parts, one account.** The website (/web) is public and found by search engines. The web app is where members book, pay, plan the trip and use rewards.
- **The website stays the front door.** Its Get the App button becomes three options: Sign in (sign in or sign up, then three quick questions), App Store and Google Play. The store buttons say Coming soon until the apps are listed.
- **One top bar on every page:** logo, location, search, then Home, Experiences, Market and Events. On the right: the trip-day chip, points, wallet, alerts and the account menu. The phone’s Scan & Pay and Profile tabs live in the wallet and account menu.
- **One code base.** Below 900 px wide, the site becomes the phone layout with the bottom tab bar, built from the same components.
- **Phone-only jobs hand off, never dead-end.** Paying at the counter, live ticket QRs, check-ins, Explore mode, posting stories and the panic button need a phone in hand. The web shows a card with a QR and Send to my phone.
- **One currency everywhere,** US$ or J$ as chosen in Settings. The mock-ups use US$ for a visitor. English, Spanish, German and French, as now.

| On the phone | On the web | Notes |
| --- | --- | --- |
| Home tab: stories, stage card, Your Day, Featured, Parties, Choose the vibe | Home | Same order; web adds a photo spots row |
| Region selector | Location picker in the top bar | Trip towns first, then parishes and towns |
| Points pill | Points chip in the top bar | Opens Rewards |
| Experiences tab: the moment, smart packages, Up Next, Parties, browse | Experiences | Moment card and planner side by side |
| Quick planner results | Plan my day | Three options side by side, send to crew |
| Experience page and booking sheet | An experience | Booking card stays beside the route |
| Discover map, and the old site’s Explore | Discover map | List on the left, map on the right |
| Market tab: 5 chapters, 12 sections | Market | Chapter bar sticks; All vendors gets a filter sidebar |
| Vendor page | A vendor | Section tabs; Scan & Pay hands off to the phone |
| Stays | A stay | Book direct with the property |
| Events, event page, ticket sheet | Events, An event | 10-minute hold, 1 ticket per account |
| Photo spots and check-in | Photo spots, A photo spot | Check-in hands off to the phone |
| Search | Search (press /) | Grouped results, keyboard to move |
| Stories | Stories viewer | Posting stays on the phone |
| Scan & Pay tab | Wallet, Scan & Pay hand-off | Paying needs the phone at the counter |
| Wallet | Wallet | Top up works fully on the web |
| Bookings, show vendor, receipts | Bookings, Ticket and receipt | Live QR stays on the phone |
| Split at the table, crew shares | Split | The shared link works on the web too |
| Trips, trip plan, crew chat, live location | Trips, Trip |  |
| Recap, yours and shared | Recap | Public, no login |
| Rewards hub, tiers, my rewards, passport, history | Rewards, Tiers, Passport | Vouchers show on the phone |
| Saved and lists | Saved |  |
| Notifications | Bell panel in the top bar |  |
| Profile, settings, security, privacy, ID check | Account | Face ID is set on the phone |
| Safety and I feel unsafe | Safety, and the live map page for the contact | The panic button is on the phone |
| Login and first questions | Log in, First questions | Same steps, one centred card |
| Invite, trip join, hotel QR and vendor QR links | Shared links | Work on any device |
| The old /web website: explore, experiences, photo spots, guides, best of, plan, for vendors, get the app | Stays as the public website | Get the App becomes Sign in, App Store and Google Play |
| Legal pages | Legal |  |
| Verify email, not me, data ready, errors | System states |  |
| Arrival flow, Explore mode, story camera, QR scanner, Door mode | Phone only | The web shows a QR to open it on the phone |

## Screen Inventory

Every screen, grouped as on the canvas. Each link opens that screen.

| Area | Screens |
| --- | --- |
| Business · phone · joining | [1 What you do](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Main) · [2 Where you are](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-JoinPlace) · [3 About you](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-JoinDetails) · [4 Photos](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-JoinPhotos) · [5 Get ready to be paid](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-JoinPay) · [In review](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-JoinDone) |
| Business · phone · every day | [Today](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Today) · [Get paid · QR](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-ShowQR) · [Make a bill](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Bill) · [Paid](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Paid) · [Calendar](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Calendar) · [Booking request](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-BookingDetail) · [Bookings settings](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Availability) |
| Business · phone · running it | [Listing](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Listing) · [Deals and rewards](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Deals) · [Money](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Money) · [Refund](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Refund) · [Menu](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Menu) · [Events](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Events) · [Event](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-EventDetail) · [Door · let in](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Door) · [Door · don’t let in](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-DoorBad) |
| Business · web | [Join](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebJoin) · [Today](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebToday) · [Calendar](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebCalendar) · [Listing editor](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebListing) · [Money](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebMoney) · [Event](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebEvent) · [Team](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebTeam) · [ETA admin queue](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-WebAdmin) |
| Guest · web | [Top bar states](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebShell) · [Home](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebHome) · [Website: Get ETA](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-SiteGetApp) · [Home states](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebStages) · [Log in](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebLogin) · [First questions](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebOnboard) · [Shared links](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebLanding) · [Experiences](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebExperiences) · [Plan my day](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebExpPlan) · [An experience](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebExperience) · [Discover map](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebDiscover) · [Market](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebMarket) · [A vendor](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebPlace) · [A stay](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebStay) · [Events](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebEvents) · [An event](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebEvent) · [Photo spots](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSpots) · [A photo spot](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSpot) · [Guide](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebGuide) · [Search](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSearch) · [Stories](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebStories) · [Trip](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebTrip) · [Trips](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebTrips) · [Bookings](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebBookings) · [Ticket and receipt](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebTicket) · [Wallet](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebWallet) · [Split](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSplit) · [Scan & Pay hand-off](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebPay) · [Rewards](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebRewards) · [Tiers](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebTiers) · [Passport](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebPassport) · [Saved](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSaved) · [Account](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebAccount) · [Safety](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSafety) · [Recap](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebRecap) · [Legal](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebLegal) · [System states](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-GuestWebSystem) |
| Shared parts | [Phone tab bar](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-TabBar) · [Web sidebar](https://claude.ai/artifact/LqrJihK9qQfPm4NWZ6MooS#artboard-Sidebar) |

**Still to mock up:** the business screens that match existing ones (sign-in, settings, help). They use the same parts, so they follow the patterns here.

## Core Flows

These are the five journeys the design is built around. Each one is a playable path on the canvas.

| Flow | Steps | Taps from opening the app |
| --- | --- | --- |
| Join ETA | What you do → Where you are → About you → Photos → Get ready to be paid → In review | About 5 minutes; only the first two steps are required to send |
| Get paid | Today → Get paid (QR) → guest pays → Paid → Next guest | 1 tap to show the QR |
| Bill a table | Today → Make a bill → add items → Show bill QR → the table splits it on their phones | 3–6 taps |
| Answer a booking | Push notice or Today → Accept (or the request screen for detail) | 1 tap from Today |
| Run the door | Event → Open Door mode → scan → Let in, or Don’t let in with the reason | 2 taps, then scanning |

- **Never more than one screen deep for daily jobs.** Getting paid, accepting a booking and checking a ticket all start from Today.
- **Every money step says when the money arrives,** from Paid (“Comes to you Mon 4 Jan”) through Money and Refund.
- **A guest’s payment shows on the business’s phone within 3 seconds,** with a sound, so nobody asks “did it go through?”.

## States Every Screen Handles

A screen isn’t done until it handles all of these. Claude Code builds each one from this table.

| State | What people see |
| --- | --- |
| First time, nothing yet | A short line on what goes here and one button to start (“No bookings yet. Turn on bookings”), never a blank page |
| Loading | Grey blocks in the shape of the content. No spinners for lists |
| Offline | A thin bar: “Offline · showing today’s bookings and guest list”. Get paid says it needs signal. Door mode keeps working |
| Error | What went wrong in plain words, what to do, and a Try again button. Money is never shown as moved when it wasn’t |
| No permission | The section is hidden for that role. A shared link to it says “Ask the owner for access” |
| Paused or in review | A gold banner at the top of Today with the reason and the one thing that fixes it |
| Payments switched off | Get paid and Make a bill show “Payments start soon”; bookings and free tickets still work |

**Sounds and buzzes (phone):** one bright sound and a short buzz for a payment arriving, a softer one for a new booking request, a double buzz for Don’t let in. Each can be turned off in Settings.

## Design System

The guest app’s existing tokens (`app/globals.css`) are the source. The business side adds no new colours or fonts.

| Token | Value | Used for |
| --- | --- | --- |
| Background | `#F2F2F7` | Every screen behind cards |
| Card | `#FFFFFF`, 16 px corners | Lists, panels, forms |
| Ink / secondary | `#000000` / `#6C6C70` | Text; secondary text passes 4.5:1 on the background |
| Rum | `#B82010` | The one main button, active tab, links |
| Gold | `#FFB800` | Money highlights, progress, the Get paid button |
| Status | Green `#34C759`, amber, red `#FF3B30` | Paid, due, refused, always with a word |
| Type | Inter 13 / 15 / 16 / 19 / 30 px; numbers at 800 weight | One scale on phone and web |
| Touch | 44 px minimum, 52–58 px for main buttons | Counter use |

**Shared parts:** buttons (main, quiet, outline, small), chips, status tags, list rows, segmented control, fields, progress bar, bottom sheet, phone tab bar and web sidebar. Claude Code builds each once as a React component and every screen uses them; no screen styles its own button.

**Dark mode** follows the guest app’s dark tokens. Door mode is always dark, so it doesn’t light up a club.

## Decisions Made Beyond The Specs

These are my calls, based on how the best apps handle the same jobs. Change any you disagree with.

1. **Five phone tabs:** Today, Calendar, Listing, Money, Menu. Events lives in Calendar and Menu instead of having its own tab. That keeps five tabs for everyone, so promoters and restaurants get the same app.
2. **Calendar instead of “Bookings”.** Bookings, requests, events and blocked time all sit on one timeline, as on Airbnb’s host calendar.
3. **Show QR is the biggest thing on Today, in gold.** It’s the action done most often, and gold separates it from rum-red buttons that change things.
4. **The table splits the bill on their phones.** The vendor makes one bill and shows one QR. Splitting happens on the guests’ side (Spec 4), so staff never do maths at the table.
5. **Joining asks only two things to apply.** Photos, menu, ID, bank and the agreement can wait until review, so more businesses finish.
6. **The web listing editor shows a live preview** of the guest page beside the form, as Shopify and Airbnb do, so owners see what guests see.
7. **Detail opens in a side panel on the web** (booking request, admin item) instead of a new page, so people can work down a list fast.
8. **Keyboard shortcuts on the web:** Q shows the QR, / searches, A accepts, D declines, Enter continues.
9. **Door mode always says who scanned a ticket first, where and when,** so staff can settle a dispute at the door without calling anyone.
10. **Refunds name the reason to the guest** with quick picks, which cuts support messages.
11. **The guest web app sits behind the website, for members:** the public website stays and its Sign in leads here, one top bar sits on every page, and anything that needs a phone in hand (paying, live QR, check-in, Explore mode) shows a hand-off card instead of a dead end.

## Build Plan

Three Claude Code prompts, in this order. Each one is checked against the mock-ups before the next starts.

1. **Shared parts first.** Build the design tokens and every shared part as components (buttons, chips, status tags, rows, fields, sheet, tab bar, sidebar, account switch), with a page that shows them all. Then rebuild every existing business screen with them, and delete the old `/vendor` screens.
2. **Business side, screen by screen.** Rebuild each phone screen and its web layout to match the mock-ups, with every state in the States table. One code base, two layouts: the sidebar from 900 px wide, the tab bar below that.
3. **Guest side on the web,** from its 38 mock-ups: the top bar and footer first, then the web app pages, then the website’s Get the App turned into Sign in, App Store and Google Play. Plus an audit of the guest phone app against the same parts.

**Done means:**

- Every screen matches its mock-up on a phone (390 px) and on a laptop (1280 px).
- Every state in the table works.
- The Spec 3, 4, 5 and 7 tests still pass.
- No screen styles its own buttons or colours.

I’ll write the first prompt once you’ve been through the canvas and the decisions.
