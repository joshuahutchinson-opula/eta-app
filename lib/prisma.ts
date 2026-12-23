import { Prisma, PrismaClient } from '@prisma/client'

// Errors where the query never reached the database, so running it again
// can't apply anything twice — safe to retry even for writes.
//   P1001: can't reach the database server
//   P2024: timed out waiting for a connection from the pool
const RETRYABLE = new Set(['P1001', 'P2024'])
const BACKOFF_MS = [300, 1000]

function isRetryable(err: unknown): boolean {
  const code = (err as { code?: string; errorCode?: string })?.code ?? (err as { errorCode?: string })?.errorCode
  return (
    (err instanceof Prisma.PrismaClientKnownRequestError || err instanceof Prisma.PrismaClientInitializationError) &&
    typeof code === 'string' &&
    RETRYABLE.has(code)
  )
}

// Guest-facing list queries (made inside withViewer(), lib/adult.ts) only
// ever see businesses that are LIVE (Spec 7), and events whose business is
// live. 18+ rows (Vendor.adultOnly, Event.adultOnly) are also left out for
// anyone not confirmed as an adult. Outside withViewer (jobs, the business
// app, admin) nothing changes.
function viewerCtx() {
  // Loaded lazily: node:async_hooks only exists on the server.
  const store = (globalThis as { __etaViewerStore?: { getStore(): { access: string } | undefined } }).__etaViewerStore
  return store?.getStore()
}
function guestFilter(args: { where?: object } | undefined, model: 'vendor' | 'event') {
  const ctx = viewerCtx()
  if (!ctx) return args
  const live = model === 'vendor' ? { state: 'LIVE' } : { OR: [{ vendorId: null }, { vendor: { state: 'LIVE' } }] }
  const and: object[] = [args?.where ?? {}, live]
  if (ctx.access !== 'adult') and.push({ adultOnly: false })
  return { ...(args ?? {}), where: { AND: and } }
}
const hideAdult = (args: { where?: object } | undefined) => guestFilter(args, 'vendor')
const hideEvent = (args: { where?: object } | undefined) => guestFilter(args, 'event')

function createClient() {
  // The Railway database proxy drops connections intermittently; ride out
  // short blips instead of failing the whole page render.
  return new PrismaClient().$extends({
    query: {
      vendor: {
        findMany: ({ args, query }) => query(hideAdult(args) as typeof args),
        findFirst: ({ args, query }) => query(hideAdult(args) as typeof args),
        count: ({ args, query }) => query(hideAdult(args) as typeof args),
      },
      event: {
        findMany: ({ args, query }) => query(hideEvent(args) as typeof args),
        findFirst: ({ args, query }) => query(hideEvent(args) as typeof args),
        count: ({ args, query }) => query(hideEvent(args) as typeof args),
      },
    },
  }).$extends({
    query: {
      async $allOperations({ args, query }) {
        for (let attempt = 0; ; attempt++) {
          try {
            return await query(args)
          } catch (err) {
            if (attempt >= BACKOFF_MS.length || !isRetryable(err)) throw err
            await new Promise(r => setTimeout(r, BACKOFF_MS[attempt]))
          }
        }
      }
    }
  })
}

type ExtendedClient = ReturnType<typeof createClient>

const globalForPrisma = globalThis as unknown as {
  prisma: ExtendedClient | undefined
}

export const prisma = globalForPrisma.prisma ?? createClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
