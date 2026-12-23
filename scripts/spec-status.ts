// scripts/spec-status.ts — `npm run spec:status`. Runs the test suite and
// prints passing, failing and todo counts per spec, plus any checklist item
// in docs/specs that has no test with its exact wording ("missing").
// Exits 1 when anything fails. Pass a spec number to see one spec's tests:
//   npm run spec:status -- 3
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { readChecklists } from './spec-checklist'

const only = process.argv.slice(2).find(a => /^\d+$/.test(a))
const out = join(process.cwd(), '.vitest-status.json')
rmSync(out, { force: true })
spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${out}`], {
  stdio: ['ignore', 'ignore', 'inherit'],
  shell: true,
})

interface Assertion { title: string; status: string; ancestorTitles: string[] }
interface Result { name: string; assertionResults: Assertion[]; status: string; message?: string }
let results: Result[] = []
try {
  results = JSON.parse(readFileSync(out, 'utf8')).testResults
} catch {
  console.error('No test results: vitest did not run. Is the test database up?')
  process.exit(1)
}
rmSync(out, { force: true })

type Row = { pass: number; fail: number; todo: number; missing: number; names: Set<string>; failed: string[] }
const rows = new Map<number, Row>()
const row = (n: number) => {
  if (!rows.has(n)) rows.set(n, { pass: 0, fail: 0, todo: 0, missing: 0, names: new Set(), failed: [] })
  return rows.get(n)!
}
for (const f of results) {
  const m = f.name.replace(/\\/g, '/').match(/tests\/spec-(\d+)\//)
  if (!m) continue
  const r = row(Number(m[1]))
  if (f.assertionResults.length === 0 && f.status === 'failed') {
    r.fail++
    r.failed.push(`${f.name}: ${f.message?.split('\n')[0] ?? 'failed to load'}`)
  }
  for (const a of f.assertionResults) {
    r.names.add(a.title)
    if (a.status === 'passed') r.pass++
    else if (a.status === 'failed') { r.fail++; r.failed.push(a.title) }
    else r.todo++
  }
}
for (const s of readChecklists()) {
  const r = row(s.spec)
  for (const item of s.items) if (!r.names.has(item)) r.missing++
}

let bad = false
console.log('\nspec   passing  failing  todo  missing')
for (const n of Array.from(rows.keys()).sort((a, b) => a - b)) {
  const r = rows.get(n)!
  if (r.fail || r.missing) bad = true
  console.log(`${String(n).padEnd(6)} ${String(r.pass).padStart(7)}  ${String(r.fail).padStart(7)}  ${String(r.todo).padStart(4)}  ${String(r.missing).padStart(7)}`)
  if ((only === undefined || Number(only) === n) && r.failed.length) for (const t of r.failed) console.log(`         ✗ ${t}`)
}
console.log()
process.exit(bad ? 1 : 0)
