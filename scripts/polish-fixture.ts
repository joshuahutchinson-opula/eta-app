// scripts/polish-fixture.ts — dev-only long data for the polish audit
// (scripts/polish-audit.ts). Adds, for the demo account (Kerry-Ann Brown):
//   - a business with a 40-character name and a 120-character description,
//     which she owns (so /biz shows it too), with a J$1,250,000 booking;
//   - an event with a long title and a long venue name;
//   - a trip with a 6-person crew and a long name;
//   - an empty saved list and a full one.
// Every row's id starts "polish_", so `remove` takes exactly these away.
//
//   npx tsx scripts/polish-fixture.ts add
//   npx tsx scripts/polish-fixture.ts remove
//
// Refuses to run against anything but a local database.
import { PrismaClient } from '@prisma/client'

const DEMO = 'cmy1818b70000oi6rlos0680u'
const P = 'polish_'

// 40 characters, 120 characters: the lengths the audit checks against.
const LONG_NAME = 'Mama Cecile’s Jerk Seafood Cliffside Hut'
const LONG_DESC = 'Slow-smoked pimento jerk pork, escovitch fish and roast breadfruit served up on the cliffs with cold Ting and a sea view'
const LONG_EVENT = 'Reggae Sunsplash Revival Night: Live Roots Sound Clash with Very Special Guests From Kingston'
const LONG_VENUE = 'Seven Mile Beach Bamboo Stage at the Old Lighthouse'
const BIG_USD = 7884.67 // J$1,250,000 at the day's rate (158.54)

function assertLocal() {
  const url = process.env.DATABASE_URL ?? ''
  if (process.env.NODE_ENV === 'production' || !/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
    console.error('polish-fixture: refusing to run, DATABASE_URL is not a local database.')
    process.exit(1)
  }
}

async function remove(db: PrismaClient) {
  await db.savedListItem.deleteMany({ where: { id: { startsWith: P } } })
  await db.savedList.deleteMany({ where: { id: { startsWith: P } } })
  await db.tripMember.deleteMany({ where: { id: { startsWith: P } } })
  await db.trip.deleteMany({ where: { id: { startsWith: P } } })
  await db.booking.deleteMany({ where: { id: { startsWith: P } } })
  await db.ticketType.deleteMany({ where: { id: { startsWith: P } } })
  await db.event.deleteMany({ where: { id: { startsWith: P } } })
  await db.businessMember.deleteMany({ where: { id: { startsWith: P } } })
  await db.vendor.deleteMany({ where: { id: { startsWith: P } } })
}

async function add(db: PrismaClient) {
  await remove(db)
  const day = (n: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); d.setUTCHours(17, 0, 0, 0); return d }
  const someImage = await db.vendor.findFirst({ where: { visibleInMarketplace: true, NOT: { images: { isEmpty: true } }, name: { not: 'Mom\'s Place' } }, select: { images: true } })

  await db.vendor.create({
    data: {
      id: `${P}v1`, name: LONG_NAME, description: LONG_DESC, category: 'FOOD', neighborhood: 'West End (Rockhouse to Rick’s)', city: 'NEGRIL',
      lat: 18.2685, lng: -78.3562, priceRange: '$$$', visibleInMarketplace: true, images: someImage?.images.slice(0, 2) ?? []
    }
  })
  await db.businessMember.create({ data: { id: `${P}m1`, vendorId: `${P}v1`, userId: DEMO, role: 'OWNER', canSeeMoney: true } })
  await db.booking.create({
    data: { id: `${P}b1`, userId: DEMO, vendorId: `${P}v1`, status: 'CONFIRMED', date: day(3), time: '19:30', partySize: 6, unitPrice: BIG_USD / 6, fees: 0, totalPrice: BIG_USD, note: 'Birthday dinner for the whole crew, cliff-side table please, two vegetarians and one nut allergy.' }
  })

  await db.event.create({
    data: { id: `${P}e1`, title: LONG_EVENT, promoterName: 'Kingston Roots Collective Sound System Promotions', description: LONG_DESC, venueName: LONG_VENUE, startAt: day(2), city: 'NEGRIL', vendorId: `${P}v1` }
  })
  await db.ticketType.create({ data: { id: `${P}tt1`, eventId: `${P}e1`, name: 'VIP Front-of-Stage Table With Bottle Service For Six', quantity: 40 } })

  await db.trip.create({
    data: {
      id: `${P}t1`, slug: `${P}t1`, name: 'Christmas Crew Trip Across Negril, Ocho Rios and Port Antonio', ownerId: DEMO, city: 'NEGRIL', status: 'PLANNING',
      startDay: day(20).toISOString().slice(0, 10), endDay: day(27).toISOString().slice(0, 10), stayName: 'The Caves Hotel Cliffside Cottages'
    } as never
  })
  const crew = ['Kerry-Ann Brown', 'Jordan Davis-Whitfield', 'Mia Rodriguez', 'Devon “Dev” Campbell', 'Natasha Williams-Grant', 'Oluwaseun Adeyemi']
  for (let i = 0; i < crew.length; i++) {
    const name = crew[i]
    await db.tripMember.create({ data: { id: `${P}tm${i}`, tripId: `${P}t1`, name, isOwner: i === 0, userId: i === 0 ? DEMO : null } as never })
  }

  await db.savedList.create({ data: { id: `${P}l0`, name: 'Empty list for later', userId: DEMO } })
  await db.savedList.create({ data: { id: `${P}l1`, name: 'Everything we want to eat in Negril this Christmas', userId: DEMO } })
  const vendors = await db.vendor.findMany({ where: { visibleInMarketplace: true }, select: { id: true }, take: 14 })
  for (let i = 0; i < vendors.length; i++) {
    const v = vendors[i]
    await db.savedListItem.create({ data: { id: `${P}li${i}`, listId: `${P}l1`, kind: 'VENDOR', refId: v.id } })
  }
}

async function main() {
  assertLocal()
  const mode = process.argv[2]
  if (mode !== 'add' && mode !== 'remove') { console.error('usage: polish-fixture.ts add|remove'); process.exit(1) }
  const db = new PrismaClient()
  try {
    if (mode === 'add') await add(db); else await remove(db)
    console.log(`polish-fixture: ${mode} done`)
  } finally {
    await db.$disconnect()
  }
}

main().catch(e => { console.error(e); process.exit(1) })
