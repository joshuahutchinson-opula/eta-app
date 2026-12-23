// scripts/remove-mock-data.ts — delete every piece of placeholder content in
// one go: vendors, events, experiences, stays, rewards and challenges
// flagged isMock, plus the Rewards demo (boosts, ledger entries, donations,
// badges and leaderboard people from scripts/seed-rewards.ts; Market locals
// and hand-picked moments from scripts/seed-market-moments.ts) (plus vendors named in MOCK_VENDOR_NAMES, for databases
// seeded before the flag existed), and the rows that point at them.
// Real users' bookings and payments are kept; their link to a removed
// vendor or experience is cleared.
// Also the seed's demo accounts: Marcus, Sarah, Devon and Tasha are removed
// (anonymised like a deleted account, with everything they "did": reviews,
// check-ins, bookings, payments, points), and Jordan's demo activity, points
// and wallet are wiped (the login stays). Flash deals and boosts left on
// removed vendors go too, and every cause's progress is recounted from real
// donations.
// Dry run by default; pass --apply to delete.
// Run: npx tsx scripts/remove-mock-data.ts [--apply]
import { PrismaClient } from '@prisma/client'
import { MOCK_VENDOR_NAMES } from '../prisma/seed-guard'

const prisma = new PrismaClient()
const apply = process.argv.includes('--apply')

/** Demo people from prisma/seed.ts (removed) and the demo login whose activity is wiped. */
const DEMO_PEOPLE = ['marcus@eta.app', 'sarah@eta.app', 'devon@eta.app', 'tasha@eta.app']
const DEMO_LOGIN = 'jordan@eta.app'
/** The full seed's demo vendor stories and flash deals (prisma/seed.ts), matched by their text. */
const SEED_STORIES = ['Fresh catch!', 'Breakfast view', 'Live music 9pm!', 'Sunset special: 2-for-1 mojitos', 'Jerk pork fresh off the fire', 'Catamaran leaving at 4pm']
const SEED_DEALS = ['20% off jerk chicken', '2-for-1 rum punch', 'Free dessert with lobster', '15% off snorkel tour', 'Happy hour all night']
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

/** Everything a demo account "did": activity, points, payments, inbox. */
async function wipeActivity(tx: Tx, ids: string[]) {
  if (!ids.length) return
  const where = { userId: { in: ids } }
  await tx.review.deleteMany({ where })
  await tx.checkIn.deleteMany({ where })
  await tx.discovery.deleteMany({ where })
  await tx.story.deleteMany({ where })
  await tx.userMoment.deleteMany({ where })
  await tx.storyView.deleteMany({ where })
  await tx.eventInterest.deleteMany({ where })
  await tx.gemConfirmation.deleteMany({ where })
  await tx.flashDealClaim.deleteMany({ where })
  await tx.challengeCompletion.deleteMany({ where })
  await tx.pointsLedger.deleteMany({ where })
  await tx.donation.deleteMany({ where })
  await tx.userBadge.deleteMany({ where })
  await tx.redemption.deleteMany({ where })
  await tx.notificationLog.deleteMany({ where })
  await tx.reviewPrompt.deleteMany({ where })
  await tx.bookingGuest.deleteMany({ where })
  await tx.questProgress.deleteMany({ where })
  const bookings = (await tx.booking.findMany({ where, select: { id: true } })).map(b => b.id)
  await tx.tripMember.updateMany({ where: { paidTransactionId: { not: null }, userId: { in: ids } }, data: { paidTransactionId: null } })
  await tx.ticket.deleteMany({ where })
  await tx.transaction.deleteMany({ where: { OR: [{ userId: { in: ids } }, { bookingId: { in: bookings } }] } })
  await tx.trip.updateMany({ where: { bookingId: { in: bookings } }, data: { bookingId: null } })
  await tx.booking.deleteMany({ where: { id: { in: bookings } } })
  // Wallets back to zero through the ledger (Spec 1: a balance is the sum of its lines).
  const wallets = await tx.moneyLine.groupBy({ by: ['account'], where: { account: { in: ids.flatMap(id => [`wallet:${id}`, `credit:${id}`]) } }, _sum: { cents: true } })
  const lines = wallets.filter(w => (w._sum.cents ?? 0) !== 0).flatMap(w => [{ account: w.account, cents: -(w._sum.cents ?? 0), kind: 'adjust' }, { account: 'eta:adjust', cents: w._sum.cents ?? 0, kind: 'adjust' }])
  if (lines.length) await tx.moneyLine.createMany({ data: lines })
  await tx.user.updateMany({ where: { id: { in: ids } }, data: { points: 0, lifetimePoints: 0, walletBalance: 0, creditCents: 0 } })
}

async function main() {
  const [vendors, events, experiences, stays, rewards, challenges] = await Promise.all([
    prisma.vendor.findMany({ where: { OR: [{ isMock: true }, { name: { in: MOCK_VENDOR_NAMES } }] }, select: { id: true, name: true } }),
    prisma.event.findMany({ where: { isMock: true }, select: { id: true, title: true } }),
    prisma.experience.findMany({ where: { isMock: true }, select: { id: true, name: true } }),
    prisma.accommodation.findMany({ where: { isMock: true }, select: { id: true, name: true } }),
    prisma.reward.findMany({ where: { isMock: true }, select: { id: true, name: true } }),
    prisma.challenge.findMany({ where: { isMock: true }, select: { id: true, title: true } })
  ])
  const demoPeople = await prisma.user.findMany({ where: { email: { in: DEMO_PEOPLE }, deletedAt: null }, select: { id: true, email: true } })
  const demoLogin = await prisma.user.findUnique({ where: { email: DEMO_LOGIN }, select: { id: true, points: true, walletBalance: true, _count: { select: { checkIns: true, reviews: true, transactions: true, pointsLedger: true } } } })
  const jordanDirty = Boolean(demoLogin && (demoLogin.points || demoLogin.walletBalance || demoLogin._count.checkIns || demoLogin._count.reviews || demoLogin._count.transactions || demoLogin._count.pointsLedger))
  const mockUsers = await prisma.user.count({ where: { isMock: true } })
  const demoIds = [...demoPeople.map(u => u.id), ...(demoLogin ? [demoLogin.id] : [])]
  const leftovers = await Promise.all([
    prisma.boost.count({ where: { isMock: true } }),
    prisma.pointsLedger.count({ where: { isMock: true } }),
    prisma.momentPick.count({ where: { isMock: true } }),
    prisma.story.count({ where: { userId: null, content: { in: SEED_STORIES } } }),
    prisma.flashDeal.count({ where: { deal: { in: SEED_DEALS } } }),
    prisma.hiddenGem.count({ where: { submittedByUserId: { in: demoIds } } })
  ])
  const realBoosts = await prisma.boost.findMany({ where: { isMock: false }, select: { title: true, vendor: { select: { name: true } } } })
  if (realBoosts.length) console.log(`Boosts not flagged as mock (kept): ${realBoosts.map(b => `${b.vendor?.name ?? 'town'} · ${b.title}`).join('; ')}`)
  const show = (label: string, names: string[]) => console.log(`${label} (${names.length}): ${names.join(', ') || '—'}`)
  show('Vendors', vendors.map(v => v.name))
  show('Events', events.map(e => e.title))
  show('Experiences', experiences.map(e => e.name))
  show('Stays', stays.map(s => s.name))
  show('Rewards', rewards.map(r => r.name))
  show('Challenges', challenges.map(c => c.title))
  show('Demo people', demoPeople.map(u => u.email))
  console.log(`Jordan's demo activity/points/wallet: ${jordanDirty ? 'yes' : 'clean'} · mock users: ${mockUsers} · mock boosts/ledger/picks/seed stories/seed deals/demo gems: ${leftovers.join('/')}`)
  const total = vendors.length + events.length + experiences.length + stays.length + rewards.length + challenges.length + demoPeople.length + (jordanDirty ? 1 : 0) + mockUsers + leftovers.reduce((a, b) => a + b, 0)
  if (!total) { console.log('\nNo mock data left.'); return }
  if (!apply) { console.log(`\nDry run — ${total} items. Re-run with --apply to delete.`); return }

  const v = vendors.map(x => x.id)
  const ev = events.map(x => x.id)
  const ex = experiences.map(x => x.id)
  const st = stays.map(x => x.id)
  await prisma.$transaction(async tx => {
    // The seed's vendor stories, flash deals and the demo accounts' hidden gems
    const seedStories = (await tx.story.findMany({ where: { userId: null, content: { in: SEED_STORIES } }, select: { id: true } })).map(x => x.id)
    await tx.storyView.deleteMany({ where: { storyId: { in: seedStories } } })
    await tx.storyReply.deleteMany({ where: { storyId: { in: seedStories } } })
    await tx.story.deleteMany({ where: { id: { in: seedStories } } })
    await tx.flashDealClaim.deleteMany({ where: { deal: { deal: { in: SEED_DEALS } } } })
    await tx.flashDeal.deleteMany({ where: { deal: { in: SEED_DEALS } } })
    const demoGems = (await tx.hiddenGem.findMany({ where: { submittedByUserId: { in: demoIds } }, select: { id: true } })).map(g => g.id)
    await tx.gemConfirmation.deleteMany({ where: { gemId: { in: demoGems } } })
    await tx.hiddenGem.deleteMany({ where: { id: { in: demoGems } } })
    // Demo people and Jordan's demo activity
    await wipeActivity(tx, [...demoPeople.map(u => u.id), ...(demoLogin ? [demoLogin.id] : [])])
    for (const u of demoPeople) {
      await tx.saved.deleteMany({ where: { userId: u.id } })
      await tx.savedList.deleteMany({ where: { userId: u.id } })
      await tx.alertSubscription.deleteMany({ where: { userId: u.id } })
      await tx.tripMember.updateMany({ where: { userId: u.id }, data: { userId: null, name: 'Former member', sharingLocation: false, lat: null, lng: null, locationAt: null } })
      await tx.user.update({ where: { id: u.id }, data: { email: `deleted+${u.id}@deleted.invalid`, name: 'Deleted user', password: null, avatarUrl: null, bio: null, referralCode: null, leaderboardOptIn: false, deletedAt: new Date(), tokenVersion: { increment: 1 } } })
    }
    // Vendors
    await tx.boost.deleteMany({ where: { vendorId: { in: v } } })
    await tx.experienceStop.deleteMany({ where: { vendorId: { in: v } } })
    await tx.tripStop.deleteMany({ where: { vendorId: { in: v } } })
    await tx.review.deleteMany({ where: { vendorId: { in: v } } })
    await tx.checkIn.deleteMany({ where: { vendorId: { in: v } } })
    await tx.discovery.deleteMany({ where: { vendorId: { in: v } } })
    await tx.story.deleteMany({ where: { vendorId: { in: v } } })
    await tx.flashDealClaim.deleteMany({ where: { deal: { vendorId: { in: v } } } })
    await tx.flashDeal.deleteMany({ where: { vendorId: { in: v } } })
    await tx.transaction.updateMany({ where: { vendorId: { in: v } }, data: { vendorId: null } })
    await tx.booking.updateMany({ where: { vendorId: { in: v } }, data: { vendorId: null } })
    await tx.redemption.updateMany({ where: { vendorId: { in: v } }, data: { vendorId: null } })
    await tx.saved.deleteMany({ where: { kind: 'VENDOR', refId: { in: v } } })
    await tx.savedListItem.deleteMany({ where: { kind: 'VENDOR', refId: { in: v } } })
    await tx.vendor.deleteMany({ where: { id: { in: v } } })
    // Events (tickets are kept as records, with their event removed only when none exist)
    const ticketed = new Set((await tx.ticket.findMany({ where: { eventId: { in: ev } }, select: { eventId: true } })).map(t => t.eventId))
    const removableEvents = ev.filter(id => !ticketed.has(id))
    await tx.saved.deleteMany({ where: { kind: 'EVENT', refId: { in: removableEvents } } })
    await tx.savedListItem.deleteMany({ where: { kind: 'EVENT', refId: { in: removableEvents } } })
    await tx.event.deleteMany({ where: { id: { in: removableEvents } } })
    if (ticketed.size) console.log(`Kept ${ticketed.size} event(s) that have tickets sold.`)
    // Experiences
    await tx.tripStop.deleteMany({ where: { experienceId: { in: ex } } })
    await tx.trip.updateMany({ where: { experienceId: { in: ex } }, data: { experienceId: null } })
    await tx.booking.updateMany({ where: { experienceId: { in: ex } }, data: { experienceId: null } })
    await tx.review.updateMany({ where: { experienceId: { in: ex } }, data: { experienceId: null } })
    await tx.bundle.deleteMany({ where: { experienceId: { in: ex } } })
    await tx.saved.deleteMany({ where: { kind: 'EXPERIENCE', refId: { in: ex } } })
    await tx.savedListItem.deleteMany({ where: { kind: 'EXPERIENCE', refId: { in: ex } } })
    await tx.experience.deleteMany({ where: { id: { in: ex } } })
    // Stays
    await tx.booking.updateMany({ where: { accommodationId: { in: st } }, data: { accommodationId: null } })
    await tx.bundle.deleteMany({ where: { accommodationId: { in: st } } })
    await tx.accommodation.deleteMany({ where: { id: { in: st } } })
    // Rewards and challenges (vouchers already issued keep their copy of the name)
    await tx.reward.deleteMany({ where: { id: { in: rewards.map(r => r.id) } } })
    await tx.challenge.deleteMany({ where: { id: { in: challenges.map(c => c.id) } } })
    // Rewards demo
    await tx.boost.deleteMany({ where: { isMock: true } })
    await tx.pointsLedger.deleteMany({ where: { isMock: true } })
    await tx.donation.deleteMany({ where: { isMock: true } })
    await tx.userBadge.deleteMany({ where: { isMock: true } })
    await tx.momentPick.deleteMany({ where: { isMock: true } })
    // Demo people (leaderboard, Market locals): what they left behind goes with them.
    const mockUsers = (await tx.user.findMany({ where: { isMock: true }, select: { id: true } })).map(u => u.id)
    await tx.review.deleteMany({ where: { userId: { in: mockUsers } } })
    await tx.checkIn.deleteMany({ where: { userId: { in: mockUsers } } })
    await tx.booking.deleteMany({ where: { userId: { in: mockUsers }, transactions: { none: {} } } })
    await tx.user.deleteMany({ where: { isMock: true } })
    for (const c of await tx.cause.findMany({ select: { id: true } })) {
      const raised = await tx.donation.aggregate({ where: { causeId: c.id }, _sum: { points: true } })
      await tx.cause.update({ where: { id: c.id }, data: { raisedPoints: raised._sum.points ?? 0 } })
    }
  }, { timeout: 60000 })
  console.log(`\nRemoved ${total} mock items.`)
}

main()
  .catch(e => { console.error(e.message ?? e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
