// app/dev/polish — before and after screenshots from scripts/polish-audit.ts,
// at 390 and 1280, with issue counts. Development only: a 404 in production.
// Run the audit with --label before and --label after to fill it.
import { notFound } from 'next/navigation'
import { promises as fs } from 'fs'
import path from 'path'
import './polish.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'ETA · polish', robots: { index: false } }

type Visit = { route: string; role: string; width: number; lang: string; issues: number; shot?: string }
type Report = { label: string; generatedAt: string; pages: number; totals: Record<string, number>; visits: Visit[]; errors: unknown[] }

const WIDTHS = [390, 1280]

async function load(label: string): Promise<Report | null> {
  try {
    const raw = await fs.readFile(path.join(process.cwd(), 'public', 'dev-polish', label, 'polish-report.json'), 'utf8')
    return JSON.parse(raw) as Report
  } catch {
    return null
  }
}

const sum = (t?: Record<string, number>) => (t ? Object.values(t).reduce((a, b) => a + b, 0) : 0)

export default async function DevPolishPage({ searchParams }: { searchParams: { lang?: string; only?: string } }) {
  if (process.env.NODE_ENV === 'production') notFound()
  const lang = searchParams.lang || 'en'
  const [before, after] = await Promise.all([load('before'), load('after')])
  const key = (v: Visit) => `${v.role}|${v.route}|${v.width}|${v.lang}`
  const index = (r: Report | null) => new Map((r?.visits ?? []).map(v => [key(v), v]))
  const b = index(before), a = index(after)
  const routes: Array<{ route: string; role: string }> = []
  const seen = new Set<string>()
  for (const v of [...(before?.visits ?? []), ...(after?.visits ?? [])]) {
    const k = v.role + '|' + v.route
    if (v.lang !== lang || seen.has(k)) continue
    if (searchParams.only && !v.route.startsWith(searchParams.only)) continue
    seen.add(k)
    routes.push({ route: v.route, role: v.role })
  }
  const types = Object.keys(before?.totals ?? after?.totals ?? {})

  return (
    <main className="pol">
      <header className="pol-head">
        <h1>Polish: before and after</h1>
        <p>Screenshots from <code>scripts/polish-audit.ts</code> at 390 and 1280. Language: {['en', 'de', 'es', 'fr'].map(l => (
          <a key={l} href={`?lang=${l}`} className={l === lang ? 'on' : ''}>{l}</a>
        ))}</p>
        {!before && !after && <p>No reports yet. Run <code>npx tsx --env-file=.env scripts/polish-audit.ts --label before</code>, then <code>--label after</code>.</p>}
        <table className="pol-totals">
          <thead><tr><th>Issue</th><th>Before</th><th>After</th></tr></thead>
          <tbody>
            {types.map(t => <tr key={t}><td>{t}</td><td>{before?.totals[t] ?? '–'}</td><td>{after?.totals[t] ?? '–'}</td></tr>)}
            <tr className="pol-sum"><td>All</td><td>{before ? sum(before.totals) : '–'}</td><td>{after ? sum(after.totals) : '–'}</td></tr>
          </tbody>
        </table>
      </header>
      {routes.map(({ route, role }) => (
        <section key={role + route} className="pol-route">
          <h2>{route} <span>{role}</span></h2>
          {WIDTHS.map(w => {
            const vb = b.get(`${role}|${route}|${w}|${lang}`), va = a.get(`${role}|${route}|${w}|${lang}`)
            return (
              <div key={w} className={`pol-pair w${w}`}>
                {[['Before', vb], ['After', va]].map(([label, v]) => {
                  const visit = v as Visit | undefined
                  return (
                    <figure key={label as string}>
                      <figcaption>{label as string} · {w} · {visit ? `${visit.issues} issues` : 'not run'}</figcaption>
                      {visit?.shot ? <a href={visit.shot} target="_blank" rel="noreferrer"><img src={visit.shot} alt={`${route} ${label} at ${w}`} loading="lazy" /></a> : <div className="pol-none">No screenshot</div>}
                    </figure>
                  )
                })}
              </div>
            )
          })}
        </section>
      ))}
    </main>
  )
}
