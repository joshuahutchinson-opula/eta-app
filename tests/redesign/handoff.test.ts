// Redesign: phone-only jobs hand off. "Send to my phone" sends the member a
// link to one of ETA's own pages, and only that.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as handoff } from '@/app/api/handoff/route'
import { safePath } from '@/lib/handoff'
import { call, lastEmailTo, makeUser, signIn } from '../helpers'

describe('Send to my phone', () => {
  it('only accepts paths on ETA itself', () => {
    expect(safePath('/tickets/abc?x=1')).toBe('/tickets/abc?x=1')
    expect(safePath('https://evil.example/pay')).toBeNull()
    expect(safePath('//evil.example/pay')).toBeNull()
    expect(safePath('/\\evil.example')).toBeNull()
    expect(safePath('javascript:alert(1)')).toBeNull()
    expect(safePath('/pay with space')).toBeNull()
  })

  it('needs a signed-in member', async () => {
    const r = await call(handoff, { body: { job: 'pay', path: '/pay' } })
    expect(r.status).toBe(401)
  })

  it('puts the link in the inbox and emails it when no phone has alerts on', async () => {
    const u = await makeUser()
    const r = await call(handoff, { token: await signIn(u), body: { job: 'ticket', path: '/tickets/t1' } })
    expect(r.status).toBe(200)
    expect(r.json.via).toBe('email')
    const note = await prisma.notificationLog.findFirst({ where: { userId: u.id, type: 'handoff' } })
    expect(note?.url).toBe('/tickets/t1')
    expect(note?.title).toBe('Your live ticket')
    expect(lastEmailTo(u.email)?.text).toContain('/tickets/t1')
  })

  it('refuses a link to another site and sends nothing', async () => {
    const u = await makeUser()
    const r = await call(handoff, { token: await signIn(u), body: { job: 'pay', path: 'https://evil.example' } })
    expect(r.status).toBe(400)
    expect(await prisma.notificationLog.count({ where: { userId: u.id, type: 'handoff' } })).toBe(0)
  })

  it('sends again each time it is pressed', async () => {
    const u = await makeUser()
    const token = await signIn(u)
    await call(handoff, { token, body: { job: 'open', path: '/' } })
    await new Promise(r => setTimeout(r, 5))
    await call(handoff, { token, body: { job: 'open', path: '/' } })
    expect(await prisma.notificationLog.count({ where: { userId: u.id, type: 'handoff' } })).toBe(2)
  })
})
