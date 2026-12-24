// Redesign: the Listing editor's menu, and the business's own deals.
// Only the owner or a manager changes them, and only for their business.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { GET as listMenu, POST as addItem, PUT as reorder } from '@/app/api/biz/[id]/menu/route'
import { PATCH as changeItem, DELETE as removeItem } from '@/app/api/biz/[id]/menu/[itemId]/route'
import { GET as listDeals, POST as addDeal } from '@/app/api/biz/[id]/deals/route'
import { DELETE as endDeal } from '@/app/api/biz/[id]/deals/[dealId]/route'
import { addMember, call, makeUser, makeVendor, signIn } from '../helpers'

async function owned() {
  const owner = await makeUser()
  const v = await makeVendor({ ownerId: owner.id })
  return { owner, v, token: await signIn(owner) }
}

describe('Menu', () => {
  it('the owner adds, changes, reorders and removes items', async () => {
    const { v, token } = await owned()
    const a = await call(addItem, { token, params: { id: v.id }, body: { name: 'Cliff rum punch', price: 6, dietaryTags: ['VEGAN'] } })
    expect(a.status).toBe(201)
    const b = await call(addItem, { token, params: { id: v.id }, body: { name: 'Snapper, escovitch', price: 21.5 } })
    expect(b.json.item.sortOrder).toBe(a.json.item.sortOrder + 1)

    const sold = await call(changeItem, { method: 'PATCH', token, params: { id: v.id, itemId: a.json.item.id }, body: { available: false, price: 6.5 } })
    expect(sold.status).toBe(200)
    expect(sold.json.item).toMatchObject({ available: false, price: 6.5, name: 'Cliff rum punch' })

    const r = await call(reorder, { method: 'PUT', token, params: { id: v.id }, body: { order: [b.json.item.id, a.json.item.id] } })
    expect(r.json.items.map((i: { name: string }) => i.name)).toEqual(['Snapper, escovitch', 'Cliff rum punch'])

    const list = await call(listMenu, { token, params: { id: v.id } })
    expect(list.json.items).toHaveLength(2) // sold-out items are still listed for the team

    expect((await call(removeItem, { method: 'DELETE', token, params: { id: v.id, itemId: a.json.item.id } })).status).toBe(200)
    expect(await prisma.menuItem.count({ where: { vendorId: v.id } })).toBe(1)
  })

  it('staff can read the menu (for Make a bill) but not change it', async () => {
    const { v, token } = await owned()
    const item = await call(addItem, { token, params: { id: v.id }, body: { name: 'Festival', price: 1 } })
    const staff = await makeUser()
    await addMember(v.id, staff.id, 'STAFF')
    const st = await signIn(staff)
    expect((await call(listMenu, { token: st, params: { id: v.id } })).status).toBe(200)
    expect((await call(addItem, { token: st, params: { id: v.id }, body: { name: 'Free food' } })).status).toBe(403)
    expect((await call(changeItem, { method: 'PATCH', token: st, params: { id: v.id, itemId: item.json.item.id }, body: { price: 0 } })).status).toBe(403)
  })

  it('cannot touch another business’s items', async () => {
    const mine = await owned()
    const theirs = await owned()
    const item = await call(addItem, { token: theirs.token, params: { id: theirs.v.id }, body: { name: 'Jerk chicken', price: 9 } })
    const r = await call(changeItem, { method: 'PATCH', token: mine.token, params: { id: mine.v.id, itemId: item.json.item.id }, body: { price: 0 } })
    expect(r.status).toBe(404)
    expect((await call(removeItem, { method: 'DELETE', token: mine.token, params: { id: mine.v.id, itemId: item.json.item.id } })).status).toBe(404)
    await call(reorder, { method: 'PUT', token: mine.token, params: { id: mine.v.id }, body: { order: [item.json.item.id] } })
    expect((await prisma.menuItem.findUnique({ where: { id: item.json.item.id } }))?.price).toBe(9)
  })

  it('refuses a bad price or diet label', async () => {
    const { v, token } = await owned()
    expect((await call(addItem, { token, params: { id: v.id }, body: { name: 'X', price: -1 } })).status).toBe(400)
    expect((await call(addItem, { token, params: { id: v.id }, body: { name: 'X', dietaryTags: ['KETO'] } })).status).toBe(400)
  })
})

describe('Deals', () => {
  it('the owner drops a deal, sees claims and uses, and ends it', async () => {
    const { v, token } = await owned()
    const expires = new Date(Date.now() + 3 * 3600000).toISOString()
    const d = await call(addDeal, { token, params: { id: v.id }, body: { deal: '2-for-1 rum punch, 4–6', expires } })
    expect(d.status).toBe(201)
    const guest = await makeUser()
    const guest2 = await makeUser()
    await prisma.flashDealClaim.create({ data: { dealId: d.json.deal.id, userId: guest.id, code: `C${Date.now()}a`, redeemedAt: new Date() } })
    await prisma.flashDealClaim.create({ data: { dealId: d.json.deal.id, userId: guest2.id, code: `C${Date.now()}b` } })

    const list = await call(listDeals, { token, params: { id: v.id } })
    expect(list.json.deals[0]).toMatchObject({ deal: '2-for-1 rum punch, 4–6', live: true, claimed: 2, used: 1 })

    expect((await call(endDeal, { method: 'DELETE', token, params: { id: v.id, dealId: d.json.deal.id } })).status).toBe(200)
    const after = await call(listDeals, { token, params: { id: v.id } })
    expect(after.json.deals[0].live).toBe(false)
  })

  it('refuses an end time in the past, and other businesses', async () => {
    const { v, token } = await owned()
    expect((await call(addDeal, { token, params: { id: v.id }, body: { deal: 'Old', expires: new Date(Date.now() - 1000).toISOString() } })).status).toBe(400)
    const other = await owned()
    const d = await call(addDeal, { token: other.token, params: { id: other.v.id }, body: { deal: 'Theirs', expires: new Date(Date.now() + 3600000).toISOString() } })
    expect((await call(endDeal, { method: 'DELETE', token, params: { id: v.id, dealId: d.json.deal.id } })).status).toBe(404)
    expect((await call(listDeals, { token, params: { id: other.v.id } })).status).toBe(403)
  })
})
