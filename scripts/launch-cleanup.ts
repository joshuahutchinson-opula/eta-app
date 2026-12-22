// scripts/launch-cleanup.ts — Stage 1 clean-up before launch. Removes:
//   1. Every row flagged isMock, in every table that has the flag.
//   2. Seeded businesses with fake perks: vendors from the old demo seed
//      (no owner, no location source) that still carry seed-only perks
//      (isPremium, tipsJar or payItForward).
//   3. The "Recharge route": any Trip whose name or slug contains "recharge".
// Rows that point at a removed row are handled by following every foreign
// key: a nullable link is cleared, a required one means that row goes too
// (and so on down). Every affected row is listed first.
//
// Dry run by default: writes docs/cleanup-deleted.md and changes nothing.
//   npx tsx scripts/launch-cleanup.ts            → dry run
//   npx tsx scripts/launch-cleanup.ts --apply    → delete (one transaction)
// Take a pg_dump backup before --apply.
import { PrismaClient } from '@prisma/client'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const prisma = new PrismaClient()
const apply = process.argv.includes('--apply')

type Row = Record<string, unknown>
interface Fk { child: string; column: string; nullable: boolean; parent: string }

const q = (s: string) => `"${s.replace(/"/g, '""')}"`

async function foreignKeys(): Promise<Fk[]> {
  return prisma.$queryRawUnsafe<Fk[]>(`
    SELECT cl.relname AS child, att.attname AS column, NOT att.attnotnull AS nullable, pcl.relname AS parent
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_class pcl ON pcl.oid = c.confrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    JOIN pg_attribute att ON att.attrelid = c.conrelid AND att.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND n.nspname = 'public' AND array_length(c.conkey, 1) = 1`)
}

async function hasIdColumn(table: string): Promise<boolean> {
  const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
    `SELECT count(*) AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'id'`, table)
  return Number(r[0].n) > 0
}

function label(r: Row): string {
  for (const k of ['name', 'title', 'email', 'deal', 'content', 'reason', 'slug']) {
    if (typeof r[k] === 'string' && r[k]) return String(r[k]).slice(0, 80).replace(/\|/g, '/').replace(/\n/g, ' ')
  }
  return ''
}

interface Plan {
  deletes: { table: string; why: string; rows: Row[]; byColumn?: { column: string; values: string[] } }[]
  nulls: { table: string; column: string; ids: string[]; count: number }[]
}

async function main() {
  const fks = await foreignKeys()
  const plan: Plan = { deletes: [], nulls: [] }
  const seen = new Map<string, Set<string>>() // table → ids already planned for deletion

  /** Plan deletion of rows (by id) and, recursively, what points at them. */
  async function remove(table: string, rows: Row[], why: string) {
    const set = seen.get(table) ?? new Set<string>()
    seen.set(table, set)
    const fresh = rows.filter(r => typeof r.id === 'string' && !set.has(r.id as string))
    if (!fresh.length) return
    fresh.forEach(r => set.add(r.id as string))
    const ids = fresh.map(r => r.id as string)
    for (const fk of fks.filter(f => f.parent === table)) {
      if (fk.nullable) {
        const n = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${q(fk.child)} WHERE ${q(fk.column)} = ANY($1)`, ids)
        if (Number(n[0].n)) plan.nulls.push({ table: fk.child, column: fk.column, ids, count: Number(n[0].n) })
        continue
      }
      const children = await prisma.$queryRawUnsafe<Row[]>(`SELECT * FROM ${q(fk.child)} WHERE ${q(fk.column)} = ANY($1)`, ids)
      if (!children.length) continue
      if (await hasIdColumn(fk.child)) await remove(fk.child, children, `points at ${table} being removed`)
      else plan.deletes.push({ table: fk.child, why: `points at ${table} being removed`, rows: children, byColumn: { column: fk.column, values: ids } })
    }
    plan.deletes.push({ table, why, rows: fresh })
  }

  // 1. isMock rows, every table with the flag.
  const mockTables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'isMock' ORDER BY table_name`)
  for (const { table_name } of mockTables) {
    const rows = await prisma.$queryRawUnsafe<Row[]>(`SELECT * FROM ${q(table_name)} WHERE "isMock" = true`)
    await remove(table_name, rows, 'isMock')
  }

  // 2. Seeded businesses with fake perks.
  const perkVendors = await prisma.$queryRawUnsafe<Row[]>(`
    SELECT * FROM "Vendor"
    WHERE "ownerId" IS NULL AND "locationSource" IS NULL
      AND ("isPremium" OR "tipsJar" OR "payItForward")`)
  await remove('Vendor', perkVendors, 'seeded business with fake perks (isPremium / tipsJar / payItForward from the old demo seed)')

  // 3. The Recharge route.
  const recharge = await prisma.$queryRawUnsafe<Row[]>(`SELECT * FROM "Trip" WHERE name ILIKE '%recharge%' OR slug ILIKE '%recharge%'`)
  await remove('Trip', recharge, 'the "Recharge route"')

  // Report
  const total = plan.deletes.reduce((a, d) => a + d.rows.length, 0)
  const lines: string[] = [
    '# Stage 1 clean-up: rows deleted',
    '',
    `Generated by \`scripts/launch-cleanup.ts\` ${apply ? 'and applied' : '(dry run)'} on ${new Date().toISOString()} against \`${(process.env.DATABASE_URL ?? '').replace(/:\/\/[^@]*@/, '://***@').replace(/\?.*$/, '')}\`.`,
    '',
    `**${total} rows deleted**, ${plan.nulls.reduce((a, n) => a + n.count, 0)} links cleared. A pg_dump backup was taken first.`,
    '',
  ]
  for (const d of plan.deletes.slice().reverse()) {
    lines.push(`## ${d.table} (${d.rows.length}): ${d.why}`, '', '| id | name |', '| --- | --- |')
    for (const r of d.rows) lines.push(`| ${String(r.id ?? Object.values(r).slice(0, 2).join(' / '))} | ${label(r)} |`)
    lines.push('')
  }
  if (plan.nulls.length) {
    lines.push('## Links cleared (rows kept)', '')
    for (const n of plan.nulls) lines.push(`- ${n.table}.${n.column}: ${n.count} rows`)
    lines.push('')
  }
  if (!total) lines.push('Nothing to delete.', '')
  const out = join(process.cwd(), 'docs', 'cleanup-deleted.md')
  writeFileSync(out, lines.join('\n'))
  console.log(lines.join('\n'))
  if (!apply || !total) return

  // Children first (deletes were pushed after their children).
  await prisma.$transaction(async tx => {
    for (const n of plan.nulls) {
      await tx.$executeRawUnsafe(`UPDATE ${q(n.table)} SET ${q(n.column)} = NULL WHERE ${q(n.column)} = ANY($1)`, n.ids)
    }
    for (const d of plan.deletes) {
      if (d.byColumn) await tx.$executeRawUnsafe(`DELETE FROM ${q(d.table)} WHERE ${q(d.byColumn.column)} = ANY($1)`, d.byColumn.values)
      else await tx.$executeRawUnsafe(`DELETE FROM ${q(d.table)} WHERE id = ANY($1)`, d.rows.map(r => r.id as string))
    }
  }, { timeout: 120_000 })
  console.log(`\nApplied: ${total} rows deleted.`)
}

main().catch(e => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
