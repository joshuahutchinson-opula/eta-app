// POST /api/cron/reminders — the booking and trip timers (lib/booking.ts,
// lib/trip.ts), booking reminders (day before, one hour
// before), event reminders, Plan B rain alerts, the "planning your next
// trip?" nudge, the daily exchange-rate refresh, and wiping accounts closed
// more than 30 days ago (Spec 6), and money (Spec 1: leftovers waiting on
// something that closed, the Monday payout batch, yesterday's reconciliation,
// problems unanswered for 48 hours). Point a
// scheduler at it every 5 minutes (the trip-end leftover refund must go out
// within 5 minutes of 11:59 pm) with the x-cron-secret header (same
// CRON_SECRET as /api/alerts/sweep). Safe to run as often as you like.
import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/lib/cron'
import { runBookingReminders, runEventReminders } from '@/lib/booking-notify'
import { getUsdToJmd } from '@/lib/exchange-rate'
import { runHomeNudges, runPlanBAlerts } from '@/lib/trip-nudges'
import { wipeClosedAccounts } from '@/lib/account'
import { runBookingJobs } from '@/lib/booking'
import { runTripJobs } from '@/lib/trip'
import { runTicketJobs } from '@/lib/event-tickets'
import { escalateProblems, runLeftoverJobs } from '@/lib/wallet'
import { runPayoutJobs } from '@/lib/payouts'
import { expireInactivePoints, syncMaturedPoints } from '@/lib/points-ledger'
import { expireVouchers } from '@/lib/vouchers'
import { runReferralJobs } from '@/lib/referrals'
import { runSplitJobs } from '@/lib/splits'
import { runTableSplitJobs } from '@/lib/table-split'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const denied = cronAuthorized(request)
  if (denied) return denied
  try {
    // Bookings (Spec 3: no-reply declines, lapses, vendor nudges, 24 h / 2 h reminders, midnight close) and trips (Spec 4: 11:59 pm end, 6 pm "Still here?").
    const bookingJobs = await runBookingJobs()
    const tripJobs = await runTripJobs()
    const ticketJobs = await runTicketJobs()
    // Splitting (Spec 4): shares past their time go to the booker's choice; table splits past 20 minutes are covered.
    const splits = { ...(await runSplitJobs()), ...(await runTableSplitJobs()) }
    const money = { leftovers: await runLeftoverJobs(), escalated: await escalateProblems(), ...(await runPayoutJobs()) }
    // Points (Spec 1) and Bring Your Crew (Spec 2): pending points mature, unused vouchers give points back, 12-month expiry, referral states.
    const points = { matured: await syncMaturedPoints(), vouchersExpired: await expireVouchers(), expired: await expireInactivePoints(), referrals: await runReferralJobs() }
    const [bookings, events, planB, homeNudges, rate, wiped] = await Promise.all([runBookingReminders(), runEventReminders(), runPlanBAlerts(), runHomeNudges(), getUsdToJmd(), wipeClosedAccounts()])
    return NextResponse.json({ bookingJobs, tripJobs, ticketJobs, splits, money, points, bookings, events, planB, homeNudges, usdToJmd: rate.rate, wipedAccounts: wiped })
  } catch (error) {
    console.error('Reminder job failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
