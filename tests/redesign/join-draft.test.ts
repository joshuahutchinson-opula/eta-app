// Joining: apply after step 2 (plan decision 5). Name, photos, phone and hours
// are needed before ETA approves, not before sending.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { approvalMissing } from '@/lib/biz'
import { POST as apply } from '@/app/api/biz/apply/route'
import { PATCH as editListing } from '@/app/api/biz/[id]/route'
import { GET as checklist } from '@/app/api/biz/[id]/checklist/route'
import { POST as adminAct } from '@/app/api/biz/admin/actions/route'
import { POST as acceptAgreement } from '@/app/api/vendor-agreement/accept/route'
import { call, makeUser, signIn } from '../helpers'

const HOURS = { mon: [['09:00', '22:00']], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
const WHERE = { types: ['VENDOR'], category: 'OTHER', city: 'NEGRIL', neighborhood: 'West End', lat: 18.26, lng: -78.36 }

describe('Joining · apply after step 2', () => {
  it('sends with only what you do and where you are, as a draft application', async () => {
    const owner = await makeUser({ name: 'Lily Brown' })
    const r = await call(apply, { token: await signIn(owner), body: WHERE })
    expect(r.status).toBe(201)
    const v = await prisma.vendor.findUniqueOrThrow({ where: { id: r.json.business.id } })
    expect(v.state).toBe('APPLIED')
    expect(v.name).toBe('New business in West End')
    expect(v.images).toEqual([])
    expect(v.phone).toBeNull()
  })

  it('lists the owner\'s to-dos first on the checklist, then what ETA checks', async () => {
    const owner = await makeUser()
    const t = await signIn(owner)
    const id = (await call(apply, { token: t, body: WHERE })).json.business.id as string
    const c = await call(checklist, { token: t, params: { id } })
    expect(c.status).toBe(200)
    expect(c.json.forApproval.slice(0, 4)).toEqual(['name', 'photos', 'phone', 'hours'])
    expect(c.json.forApproval).toContain('agreement')
  })

  it('can\'t be approved until name, photos, phone and hours are in; saving them clears each one', async () => {
    const owner = await makeUser()
    const t = await signIn(owner)
    const admin = await signIn(await makeUser({ role: 'ADMIN' }))
    const id = (await call(apply, { token: t, body: WHERE })).json.business.id as string
    await prisma.user.update({ where: { id: owner.id }, data: { idVerifiedAt: new Date() } })
    await prisma.vendor.update({ where: { id }, data: { bankAccountRef: 'ref', bankAccountName: 'Lily Brown', trn: '123-456-789' } })
    expect((await call(acceptAgreement, { token: t, body: { vendorId: id, typedName: 'Lily Brown' } })).status).toBe(201)

    const approve = () => call(adminAct, { token: admin, body: { action: 'approve_business', targetId: id, reason: 'Visited, matches the photos' } })
    const first = await approve()
    expect(first.status).toBe(409)
    expect(first.json.error).toMatch(/name, photos, phone, hours/)

    expect((await call(editListing, { method: 'PATCH', token: t, params: { id }, body: { name: 'Miss Lily’s', phone: '+1 876 555 0199', hours: HOURS } })).status).toBe(200)
    expect(await approvalMissing(id)).toEqual(['photos'])
    await call(editListing, { method: 'PATCH', token: t, params: { id }, body: { images: ['https://img.example.test/shop.jpg'] } })
    expect(await approvalMissing(id)).toEqual([])
    expect((await approve()).status).toBe(200)
    expect((await prisma.vendor.findUniqueOrThrow({ where: { id } })).name).toBe('Miss Lily’s')
  })

  it('still refuses a step-2 application with no location', async () => {
    const r = await call(apply, { token: await signIn(await makeUser()), body: { types: ['VENDOR'], category: 'OTHER', city: 'NEGRIL' } })
    expect(r.status).toBe(400)
  })
})
