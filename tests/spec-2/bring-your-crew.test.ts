// Spec 2 · bring-your-crew — acceptance tests, named exactly as the checklist.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { payFromWallet } from '@/lib/wallet-pay'
import { refundPayment } from '@/lib/biz-pay'
import { pointsAddUp, pointsFromLedger } from '@/lib/points-ledger'
import { applyReferralCode, ensureReferralCode, friendProgress, getReferralSummary, notifyReferralFor, runReferralJobs } from '@/lib/referrals'
import { POST as claimRoute } from '@/app/api/account/claim/route'
import { POST as addCodeRoute } from '@/app/api/referrals/route'
import { GET as inviteRoute } from '@/app/api/referrals/invite/[code]/route'
import { GET as hubRoute } from '@/app/api/rewards/hub/route'
import { POST as adminAct } from '@/app/api/biz/admin/actions/route'
import { call, makeUser, makeVendor, reason, signIn, uid } from '../helpers'

const DAY = 86_400_000

async function inviter(name = 'Jordan Hall') {
  const u = await makeUser({ name })
  return { u, code: (await ensureReferralCode(u.id))! }
}
async function friend(code: string | null, o: { name?: string; wallet?: number } = {}) {
  const f = await makeUser({ name: o.name ?? `Maya Brown${uid()}`, wallet: o.wallet ?? 100 })
  const r = code ? await applyReferralCode(f.id, code) : null
  return { f, r }
}
/** A wallet payment at a new vendor each time (one vendor for every friend looks farmed). */
const pay = async (userId: string, cents: number, o: { tipCents?: number; vendorId?: string } = {}) =>
  prisma.$transaction(async tx => payFromWallet(tx, { userId, cents, tipCents: o.tipCents ?? 0, vendorId: o.vendorId ?? (await makeVendor()).id, description: 'Sale' }))
const referralOf = (refereeId: string) => prisma.referral.findUniqueOrThrow({ where: { refereeId } })
const bonusLines = (referralId: string) => prisma.pointsLedger.findMany({ where: { referralId }, orderBy: { createdAt: 'asc' } })
const net = async (userId: string, referralId: string) => (await prisma.pointsLedger.aggregate({ where: { userId, referralId }, _sum: { points: true } }))._sum.points ?? 0
const notes = (userId: string, keyPart: string) => prisma.notificationLog.findMany({ where: { userId, key: { contains: keyPart } } })

describe("Spec 2 · bring-your-crew", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("A link applies its code at sign-up, including after onboarding and an app restart; a typed code works the same.", async () => {
    const a = await inviter('Ann Lee')
    const j = await inviter('Jordan Hall')
    // The landing page: "Jordan invited you: get 200 bonus points".
    const landing = await call(inviteRoute, { params: { code: j.code } })
    expect(landing.json).toMatchObject({ inviter: 'Jordan', friendBonus: 200, code: j.code })
    expect((await call(inviteRoute, { params: { code: 'NOPE-0000' } })).json.error).toBe('We can’t find that code')

    // The phone: storage that survives onboarding and an app restart.
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) })
    let token = ''
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const r = await call(claimRoute, { token, body: JSON.parse(init.body) })
      return { ok: r.status < 300, status: r.status, json: async () => r.json }
    })
    // Two links opened: the last one before sign-up wins.
    let flow = await import('@/lib/auth-flow')
    flow.rememberLink({ referralCode: a.code })
    flow.rememberLink({ referralCode: j.code })
    // Onboarding, then the app is closed and opened again (a fresh copy of the code).
    vi.resetModules()
    flow = await import('@/lib/auth-flow')
    const maya = await makeUser({ name: 'Maya Brown' })
    token = await signIn(maya)
    await flow.afterSignIn()
    expect(await referralOf(maya.id)).toMatchObject({ referrerId: j.u.id, status: 'JOINED' })
    expect(store.has('eta_pending_links')).toBe(false)

    // A link opened more than 30 days before sign-up is forgotten.
    flow.rememberLink({ referralCode: j.code })
    store.set('eta_pending_links', JSON.stringify({ ...JSON.parse(store.get('eta_pending_links')!), at: Date.now() - 31 * DAY }))
    const late = await makeUser()
    token = await signIn(late)
    await flow.afterSignIn()
    expect(await prisma.referral.count({ where: { refereeId: late.id } })).toBe(0)

    // A typed code works the same (case doesn't matter); a code that doesn't exist lets sign-up continue without one.
    const typed = await makeUser()
    const r = await call(claimRoute, { token: await signIn(typed), body: { referralCode: j.code.toLowerCase() } })
    expect(r.status).toBe(200)
    expect(r.json.referral).toBe(true)
    expect(await referralOf(typed.id)).toMatchObject({ referrerId: j.u.id, status: 'JOINED' })
    const wrong = await makeUser()
    const w = await call(claimRoute, { token: await signIn(wrong), body: { referralCode: 'NOPE-0000' } })
    expect(w.status).toBe(200)
    expect(w.json.referral).toBe(false)
  })

  it("A code added in Profile works within 7 days and before spending, and is refused otherwise.", async () => {
    const j = await inviter()
    const add = async (userId: string, code = j.code) => {
      const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } })
      return call(addCodeRoute, { token: await signIn(u), body: { code } })
    }
    const fresh = await makeUser({ wallet: 50 })
    const ok = await add(fresh.id)
    expect(ok.status).toBe(200)
    expect(ok.json.status).toBe('JOINED')
    // Day 6: still fine.
    const day6 = await makeUser()
    await prisma.user.update({ where: { id: day6.id }, data: { createdAt: new Date(Date.now() - 6 * DAY) } })
    expect((await add(day6.id)).status).toBe(200)
    // Day 8: too late.
    const day8 = await makeUser()
    await prisma.user.update({ where: { id: day8.id }, data: { createdAt: new Date(Date.now() - 8 * DAY) } })
    const lateR = await add(day8.id)
    expect(lateR.status).toBe(409)
    expect(lateR.json.error).toBe('Codes have to be added within 7 days of signing up')
    // Already spent: refused.
    const spent = await makeUser({ wallet: 50 })
    await pay(spent.id, 500)
    const s = await add(spent.id)
    expect(s.status).toBe(409)
    expect(s.json.error).toBe('Codes have to be added before your first purchase')
    // Unknown and own codes.
    expect((await add(fresh.id, 'NOPE-1234')).json.error).toBe('We can’t find that code')
    expect((await add(j.u.id)).json.error).toBe('That’s your own code')
    expect(await prisma.referral.count({ where: { refereeId: { in: [day8.id, spent.id] } } })).toBe(0)
  })

  it("The first code applied can't be changed.", async () => {
    const a = await inviter('Ann Lee')
    const b = await inviter('Ben Ford')
    const { f } = await friend(a.code)
    expect(await applyReferralCode(f.id, b.code)).toMatchObject({ ok: false, reason: 'A code is already on your account' })
    const r = await call(addCodeRoute, { token: await signIn(f), body: { code: b.code } })
    expect(r.status).toBe(409)
    // Twice at once with different codes: one wins.
    const g = await makeUser()
    const both = await Promise.all([applyReferralCode(g.id, a.code), applyReferralCode(g.id, b.code)])
    expect(both.filter(x => x.ok)).toHaveLength(1)
    expect(await prisma.referral.count({ where: { refereeId: g.id } })).toBe(1)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).referredById).toBe(a.u.id)
    expect(await referralOf(f.id)).toMatchObject({ referrerId: a.u.id })
  })

  it("The friend's first $10 from the wallet (several payments, tips excluded) qualifies; $9.99 doesn't.", async () => {
    const j = await inviter()
    const short = await friend(j.code)
    await pay(short.f.id, 600, { tipCents: 300 })
    await pay(short.f.id, 399, { tipCents: 500 })
    expect(await referralOf(short.f.id)).toMatchObject({ status: 'JOINED', spentCents: 999 })
    expect(await bonusLines((await referralOf(short.f.id)).id)).toHaveLength(0)
    const enough = await friend(j.code)
    await pay(enough.f.id, 600, { tipCents: 500 })
    expect((await referralOf(enough.f.id)).status).toBe('JOINED')
    await pay(enough.f.id, 400)
    expect(await referralOf(enough.f.id)).toMatchObject({ status: 'QUALIFIED', spentCents: 1000 })
  })

  it("Qualifying pays 200 to the friend and 300 to the inviter, both pending 3 days, exactly once, even with simultaneous payments.", async () => {
    const j = await inviter()
    const { f } = await friend(j.code)
    const v = await makeVendor()
    const v2 = await makeVendor()
    const before = Date.now()
    await Promise.all(Array.from({ length: 6 }, (_, i) => pay(f.id, 1000, { vendorId: i % 2 ? v.id : v2.id })))
    const ref = await referralOf(f.id)
    expect(ref.status).toBe('QUALIFIED')
    const lines = await bonusLines(ref.id)
    expect(lines.map(l => [l.userId, l.reason, l.points]).sort()).toEqual([[f.id, 'referral_friend', 200], [j.u.id, 'referral_inviter', 300]].sort())
    for (const l of lines) {
      expect(l.availableAt!.getTime()).toBeGreaterThanOrEqual(before + 3 * DAY - 5000)
      expect(l.availableAt!.getTime()).toBeLessThanOrEqual(Date.now() + 3 * DAY)
    }
    expect(await pointsFromLedger(prisma, j.u.id)).toMatchObject({ available: 0, pending: 300, lifetime: 300 })
    // 3 days later: Rewarded, and spendable.
    const later = new Date(Date.now() + 3 * DAY + 60_000)
    await runReferralJobs(later)
    await runReferralJobs(later)
    expect((await referralOf(f.id)).status).toBe('REWARDED')
    expect(await pointsFromLedger(prisma, j.u.id, later)).toMatchObject({ available: 300, pending: 0 })
    expect(await bonusLines(ref.id)).toHaveLength(2)
  })

  it("A refund under $10 during the 3 days cancels both bonuses; after that they stand.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const j = await inviter()
    // Within the 3 days: $12, then $5 back → $7 → Cancelled; both bonuses cancelled.
    const a = await friend(j.code)
    const sale = await pay(a.f.id, 1200)
    const refA = await referralOf(a.f.id)
    expect(refA.status).toBe('QUALIFIED')
    await refundPayment({ transactionId: sale.id, amountCents: 500, byUserId: admin.id, byAdmin: true })
    expect(await referralOf(a.f.id)).toMatchObject({ status: 'CANCELLED', spentCents: 700 })
    expect(await net(a.f.id, refA.id)).toBe(0)
    expect(await net(j.u.id, refA.id)).toBe(0)
    // Spending more afterwards doesn't bring them back.
    await pay(a.f.id, 1000)
    expect((await referralOf(a.f.id)).status).toBe('CANCELLED')
    // A refund that stays at $10 or more changes nothing.
    const b = await friend(j.code)
    const saleB = await pay(b.f.id, 1500)
    await refundPayment({ transactionId: saleB.id, amountCents: 300, byUserId: admin.id, byAdmin: true })
    expect((await referralOf(b.f.id)).status).toBe('QUALIFIED')
    // After the 3 days: they stand.
    const c = await friend(j.code)
    const saleC = await pay(c.f.id, 1200)
    const refC = await referralOf(c.f.id)
    await prisma.referral.update({ where: { id: refC.id }, data: { availableAt: new Date(Date.now() - 60_000) } })
    await prisma.pointsLedger.updateMany({ where: { referralId: refC.id }, data: { availableAt: new Date(Date.now() - 60_000) } })
    await runReferralJobs()
    expect((await referralOf(c.f.id)).status).toBe('REWARDED')
    await refundPayment({ transactionId: saleC.id, amountCents: 1200, byUserId: admin.id, byAdmin: true })
    expect((await referralOf(c.f.id)).status).toBe('REWARDED')
    expect(await net(c.f.id, refC.id)).toBe(200)
    expect(await net(j.u.id, refC.id)).toBe(300)
    expect((await pointsAddUp()).ok).toBe(true)
  })

  it("Day 91 with no qualifying spend → Expired; no bonuses.", async () => {
    const j = await inviter()
    const { f } = await friend(j.code, { name: 'Maya Brown' })
    const ref = await referralOf(f.id)
    // The 90 days are counted from sign-up.
    expect(ref.expiresAt!.getTime() - f.createdAt.getTime()).toBe(90 * DAY)
    await pay(f.id, 500)
    // Day 91: the window has closed, so reaching $10 now pays nothing, even before the job runs.
    await prisma.referral.update({ where: { id: ref.id }, data: { expiresAt: new Date(Date.now() - 60_000) } })
    await pay(f.id, 1000)
    expect(await bonusLines(ref.id)).toHaveLength(0)
    await runReferralJobs()
    expect((await referralOf(f.id)).status).toBe('EXPIRED')
    expect((await notes(j.u.id, `ref:${ref.id}:expired`))[0]?.title).toBe('Maya’s invite expired')
    // A friend who deletes their account before qualifying: Expired too.
    const gone = await friend(j.code)
    await prisma.user.update({ where: { id: gone.f.id }, data: { deletedAt: new Date() } })
    await runReferralJobs()
    expect((await referralOf(gone.f.id)).status).toBe('EXPIRED')
    expect(await bonusLines((await referralOf(gone.f.id)).id)).toHaveLength(0)
  })

  it("Same device, card or phone → Rejected; more than 5 in a week → Held for review.", async () => {
    const j = await inviter()
    const expectRejected = async (f: { id: string }, why: string) => {
      const ref = await referralOf(f.id)
      expect(ref).toMatchObject({ status: 'REJECTED', reason: why })
      // Both are told it doesn't qualify; spending $10 pays nothing.
      expect(await notes(j.u.id, `ref:${ref.id}:rejected:i`)).toHaveLength(1)
      expect((await notes(f.id, `ref:${ref.id}:rejected:f`))[0]?.title).toBe('This invite doesn’t qualify')
      await pay(f.id, 1000)
      expect(await bonusLines(ref.id)).toHaveLength(0)
    }
    // Same device.
    await signIn(j.u, 'phone-shared')
    const d = await makeUser({ wallet: 50 })
    await signIn(d, 'phone-shared')
    expect((await applyReferralCode(d.id, j.code)).status).toBe('REJECTED')
    await expectRejected(d, 'Same device')
    // A previous ETA account on the friend's phone.
    const oldie = await makeUser()
    await signIn(oldie, 'phone-old')
    await new Promise(r => setTimeout(r, 5))
    const p = await makeUser({ wallet: 50 })
    await signIn(p, 'phone-old')
    await applyReferralCode(p.id, j.code)
    await expectRejected(p, 'Had an ETA account on this device')
    // Same phone number.
    const digits = String(Math.floor(Math.random() * 1e7)).padStart(7, '0')
    await prisma.user.update({ where: { id: j.u.id }, data: { phone: `+1876${digits}` } })
    const ph = await makeUser({ wallet: 50 })
    await prisma.user.update({ where: { id: ph.id }, data: { whatsappNumber: `+1 (876) ${digits.slice(0, 3)}-${digits.slice(3)}` } })
    await applyReferralCode(ph.id, j.code)
    await expectRejected(ph, 'Same phone number')
    // A card added after joining is caught when the friend qualifies.
    await prisma.topUp.create({ data: { userId: j.u.id, amountCents: 1000, status: 'CONFIRMED', requestKey: `c-${uid()}`, cardRef: 'card-5555' } })
    const lateCard = await makeUser({ wallet: 50 })
    expect((await applyReferralCode(lateCard.id, j.code)).status).toBe('JOINED')
    await prisma.topUp.updateMany({ where: { userId: lateCard.id }, data: { cardRef: 'card-5555' } })
    await pay(lateCard.id, 1000)
    expect(await referralOf(lateCard.id)).toMatchObject({ status: 'REJECTED', reason: 'Same card' })
    // Same card.
    await prisma.topUp.create({ data: { userId: j.u.id, amountCents: 1000, status: 'CONFIRMED', requestKey: `c-${uid()}`, cardRef: 'card-4242' } })
    const card = await makeUser({ wallet: 50 })
    await prisma.topUp.updateMany({ where: { userId: card.id }, data: { cardRef: 'card-4242' } })
    await applyReferralCode(card.id, j.code)
    await expectRejected(card, 'Same card')
    // Inviting yourself with another address.
    const me = await makeUser({ email: `jordan.hall+${uid()}@example.test` })
    const me2 = await makeUser({ email: `jordanhall@example.test`, wallet: 50 })
    const mine = (await ensureReferralCode(me.id))!
    await prisma.user.update({ where: { id: me.id }, data: { email: me.email.replace(/\+.*@/, '@') .replace('jordanhall', 'jordan.hall') } })
    await applyReferralCode(me2.id, mine)
    expect((await referralOf(me2.id)).reason).toBe('Inviting yourself')

    // More than 5 in a week: the 6th is held, nothing paid until an admin approves.
    const busy = await inviter('Busy Bee')
    const friends = []
    for (let i = 0; i < 6; i++) {
      const { f } = await friend(busy.code)
      await pay(f.id, 1000)
      friends.push(f)
    }
    const statuses = await Promise.all(friends.map(async f => (await referralOf(f.id)).status))
    expect(statuses).toEqual(['QUALIFIED', 'QUALIFIED', 'QUALIFIED', 'QUALIFIED', 'QUALIFIED', 'HELD'])
    const held = await referralOf(friends[5].id)
    expect(held.reason).toBe('More than 5 in a week')
    expect(await bonusLines(held.id)).toHaveLength(0)
    const admin = await makeUser({ role: 'ADMIN' })
    const ok = await call(adminAct, { token: await signIn(admin), headers: reason('Real friends from the same hotel'), body: { action: 'approve_referral', targetId: held.id, reason: 'Real friends from the same hotel' } })
    expect(ok.status).toBe(200)
    expect((await referralOf(friends[5].id)).status).toBe('QUALIFIED')
    expect(await bonusLines(held.id)).toHaveLength(2)

    // Friends all spending just $10 at the same vendor: held; an admin rejects it.
    const farm = await inviter('Farm Er')
    const v = await makeVendor()
    const farmed = []
    for (let i = 0; i < 3; i++) {
      const { f } = await friend(farm.code)
      await pay(f.id, 1000, { vendorId: v.id })
      farmed.push(f)
    }
    const third = await referralOf(farmed[2].id)
    expect(third).toMatchObject({ status: 'HELD', reason: 'Friends all spent just $10 at the same vendor' })
    const no = await call(adminAct, { token: await signIn(admin), headers: reason('Fake accounts'), body: { action: 'reject_referral', targetId: third.id, reason: 'Fake accounts' } })
    expect(no.status).toBe(200)
    expect(await referralOf(farmed[2].id)).toMatchObject({ status: 'REJECTED', reason: 'Fake accounts' })

    // A paused account: its bonuses wait until it's cleared.
    const paused = await inviter('Pat Ward')
    const { f: pf } = await friend(paused.code)
    await prisma.user.update({ where: { id: pf.id }, data: { redeemPausedAt: new Date(), redeemPausedReason: 'chargeback' } })
    await pay(pf.id, 1000)
    expect((await referralOf(pf.id)).status).toBe('HELD')
    const { clearAccount } = await import('@/lib/fraud')
    await clearAccount(pf.id)
    expect((await referralOf(pf.id)).status).toBe('QUALIFIED')
  })

  it("The 26th referral in a year pays the friend but not the inviter.", async () => {
    const j = await inviter()
    // 25 rewarded referrals over the last year (none this week).
    const ids = Array.from({ length: 25 }, () => `u-${uid()}`)
    await prisma.user.createMany({ data: ids.map(id => ({ id, name: 'Old Friend', email: `${id}@example.test` })) })
    await prisma.referral.createMany({ data: ids.map((refereeId, i) => ({ referrerId: j.u.id, refereeId, status: 'REWARDED' as const, pointsAwarded: 300, spentCents: 1000, qualifiedAt: new Date(Date.now() - (30 + i * 10) * DAY) })) })
    expect((await getReferralSummary(j.u.id)).invitesLeftThisYear).toBe(0)
    const { f } = await friend(j.code, { name: 'Maya Brown' })
    await pay(f.id, 1000)
    const ref = await referralOf(f.id)
    expect(ref).toMatchObject({ status: 'QUALIFIED', inviterCapped: true, pointsAwarded: 0 })
    const lines = await bonusLines(ref.id)
    expect(lines.map(l => [l.userId, l.points])).toEqual([[f.id, 200]])
    // The inviter is told they've hit the yearly limit.
    await notifyReferralFor(f.id)
    const note = (await notes(j.u.id, `ref:${ref.id}:qualified:i`))[0]
    expect(note.body).toContain('yearly limit')
    // An inviter whose account is closed: the friend still gets 200.
    const c = await inviter('Closed Account')
    const { f: cf } = await friend(c.code)
    await prisma.user.update({ where: { id: c.u.id }, data: { closedAt: new Date() } })
    await pay(cf.id, 1000)
    const cref = await referralOf(cf.id)
    expect((await bonusLines(cref.id)).map(l => [l.userId, l.points])).toEqual([[cf.id, 200]])
  })

  it("Each notification in the table is sent once, at the right moment.", async () => {
    const j = await inviter()
    const { f } = await friend(j.code, { name: 'Maya Brown' })
    const ref = await referralOf(f.id)
    const titles = async (userId: string) => (await prisma.notificationLog.findMany({ where: { userId, key: { startsWith: `ref:${ref.id}:` } }, orderBy: { createdAt: 'asc' } })).map(n => n.title)
    // Friend signs up.
    expect(await titles(j.u.id)).toEqual(['Maya joined with your code'])
    expect(await titles(f.id)).toEqual(['Welcome! Spend $10 to unlock 200 bonus points'])
    // Nothing yet about expiry; 7 days before it, the friend is told once.
    await runReferralJobs()
    expect(await titles(f.id)).toHaveLength(1)
    await prisma.referral.update({ where: { id: ref.id }, data: { expiresAt: new Date(Date.now() + 6.5 * DAY) } })
    await runReferralJobs()
    await runReferralJobs()
    expect(await titles(f.id)).toEqual(['Welcome! Spend $10 to unlock 200 bonus points', 'Your 200 bonus points expire in 7 days'])
    // Friend qualifies (Scan & Pay sends at once; the 5-minute job covers the rest).
    await pay(f.id, 1000)
    await notifyReferralFor(f.id)
    await runReferralJobs()
    expect(await titles(j.u.id)).toEqual(['Maya joined with your code', 'Maya qualified: 300 points are on the way'])
    expect((await titles(f.id)).slice(2)).toEqual(['200 bonus points unlocked'])
    // 3 days later.
    const later = new Date(Date.now() + 3 * DAY + 60_000)
    await runReferralJobs(later)
    await runReferralJobs(later)
    expect((await titles(j.u.id)).slice(2)).toEqual(['300 points are ready to spend'])
    expect((await titles(f.id)).slice(3)).toEqual(['200 points are ready to spend'])
    // Every notice exactly once.
    const all = await prisma.notificationLog.findMany({ where: { key: { startsWith: `ref:${ref.id}:` } } })
    expect(new Set(all.map(n => n.key)).size).toBe(all.length)
    expect(all).toHaveLength(7)
  })

  it("The inviter's list and the friend's progress card always match the referral's state and spend.", async () => {
    const j = await inviter()
    const { f } = await friend(j.code, { name: 'Maya Brown' })
    const token = await signIn(f)
    const check = async (list: string, card: string | null, status: string) => {
      const s = await getReferralSummary(j.u.id)
      const line = s.friends.find(x => x.name === 'Maya')!
      expect(line).toMatchObject({ progress: list, status })
      expect(line.spentCents).toBe((await referralOf(f.id)).spentCents)
      const hub = await call(hubRoute, { token, url: 'http://localhost/api/rewards/hub?city=NEGRIL' })
      expect(hub.json.crewProgress?.text ?? null).toBe(card)
      expect((await friendProgress(f.id))!.status).toBe(status)
    }
    await check('$0 of $10 · 90 days left', '$0 of $10 to unlock 200 bonus points · 90 days left', 'JOINED')
    await pay(f.id, 600, { tipCents: 200 })
    await check('$6 of $10 · 90 days left', '$6 of $10 to unlock 200 bonus points · 90 days left', 'JOINED')
    await pay(f.id, 50)
    await check('$6.50 of $10 · 90 days left', '$6.50 of $10 to unlock 200 bonus points · 90 days left', 'JOINED')
    await prisma.referral.update({ where: { refereeId: f.id }, data: { expiresAt: new Date(Date.now() + 18 * DAY - 60_000) } })
    await check('$6.50 of $10 · 18 days left', '$6.50 of $10 to unlock 200 bonus points · 18 days left', 'JOINED')
    await pay(f.id, 350)
    await check('Qualified', null, 'QUALIFIED')
    const s = await getReferralSummary(j.u.id)
    expect(s).toMatchObject({ invited: 1, pointsEarned: 300, invitesLeftThisYear: 24, friendBonus: 200, inviterBonus: 300 })
    expect(s.shareText).toMatch(/^Get 200 bonus points on ETA, the Jamaica app\. Join with my link: .*\/r\//)
    await runReferralJobs(new Date(Date.now() + 3 * DAY + 60_000))
    await check('Rewarded', null, 'REWARDED')
  })

  it("Every bonus is a points ledger line linked to its referral; balances equal the ledger.", async () => {
    const j = await inviter()
    const { f } = await friend(j.code)
    await pay(f.id, 1000)
    const ref = await referralOf(f.id)
    const lines = await bonusLines(ref.id)
    expect(lines).toHaveLength(2)
    for (const l of lines) {
      expect(l).toMatchObject({ kind: 'earn', referralId: ref.id, sourceType: 'referral', sourceId: ref.id })
      expect(l.availableAt).not.toBeNull()
    }
    // Bonus points count toward tier straight away and show as pending.
    const inv = await prisma.user.findUniqueOrThrow({ where: { id: j.u.id } })
    expect(inv.lifetimePoints).toBe(300)
    expect((await pointsFromLedger(prisma, j.u.id)).pending).toBe(300)
    expect((await pointsFromLedger(prisma, f.id)).pending).toBe(200 + 20)
    expect((await pointsAddUp()).ok).toBe(true)
  })
})
