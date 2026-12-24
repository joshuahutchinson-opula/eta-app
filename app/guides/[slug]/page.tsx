// app/guides/[slug]/page.tsx — a guide or a "best of" list inside the guest
// app (docs/mockups/redesign/GuestWebGuide.dc.html): a photo header, the
// intro, places ranked live from ETA (lib/editorial.ts queries, the same as
// the public /web pages), the copy sections, and a way into Experiences.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import Img from '@/components/Img'
import { getBestOf, getGuide, type EditorialSection } from '@/lib/editorial'
import { queryVendors } from '@/lib/vendor-query'
import { CATEGORY_LABELS } from '@/lib/vendor-types'

export const dynamic = 'force-dynamic'

export default async function GuestGuidePage({ params }: { params: { slug: string } }) {
  const page = getGuide(params.slug) ?? getBestOf(params.slug)
  if (!page) notFound()
  const lists = await Promise.all(page.sections.map(async (s: EditorialSection) =>
    s.type === 'vendors' ? (await queryVendors(s.filter, { sort: s.sort ?? 'recommended', take: s.limit ?? 9 })).items : null))
  const ranked = lists.flatMap(l => l ?? [])
  const hero = ranked.find(v => v.image)?.image ?? null
  const [intro, ...rest] = page.sections
  return (
    <main className="gd">
      <header className="gd-hero">
        {hero && <Img src={hero} alt="" width={1600} height={700} sizes="100vw" priority />}
        <span className="gd-shade" />
        <div className="gd-hero-t">
          <p className="gd-eyebrow">{page.eyebrow}{ranked.length ? ' · ranked live from ETA check-ins' : ''}</p>
          <h1>{page.title}</h1>
          <p>{ranked.length ? `${ranked.length} spots ranked by locals` : page.dek}</p>
        </div>
      </header>
      <div className="gd-body">
        {intro?.type === 'copy' ? intro.body.map((p, i) => <p key={i} className="gd-copy">{p}</p>) : <p className="gd-copy">{page.dek}</p>}
        {(intro?.type === 'copy' ? rest : page.sections).map((s, i) => {
          const items = lists[intro?.type === 'copy' ? i + 1 : i]
          if (s.type === 'copy') return (
            <section key={i}>
              {s.heading && <h2 className="gd-h2">{s.heading}</h2>}
              {s.body.map((p, j) => <p key={j} className="gd-copy">{p}</p>)}
            </section>
          )
          if (s.type === 'vendors' && items?.length) return (
            <section key={i} className="gd-list">
              {s.heading && <h2 className="gd-h2">{s.heading}</h2>}
              {items.map((v, n) => (
                <Link key={v.id} href={`/vendor/${v.id}`} className="gd-row">
                  <b className="gd-n num">{n + 1}</b>
                  <span className="gd-img">{v.image && <Img src={v.image} alt="" width={520} height={320} sizes="260px" />}</span>
                  <span className="gd-t">
                    <strong>{v.name}</strong>
                    <small>{v.description.split('. ')[0]}</small>
                    <span className="gd-tags">
                      {v.rating ? <span className="ui-tag">★ {v.rating.toFixed(1)}</span> : null}
                      {v.priceRange && <span className="ui-tag">{v.priceRange}</span>}
                      <span className="ui-tag">{CATEGORY_LABELS[v.category] ?? v.category}</span>
                      {v.isPremium && <span className="ui-tag due">★ B.O.N</span>}
                    </span>
                  </span>
                </Link>
              ))}
            </section>
          )
          return null
        })}
        <div className="gd-cta">
          <b>Do them in one day</b>
          <Link href="/experiences" className="ui-btn main lg">Plan my day</Link>
        </div>
      </div>
    </main>
  )
}
