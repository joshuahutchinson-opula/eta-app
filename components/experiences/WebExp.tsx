// components/experiences/WebExp.tsx — pieces of the Experiences tab from
// 900 px wide (docs/mockups/redesign/GuestWebExperiences.dc.html):
//   WebPlanPanel  "Plan my day" as chips beside the moment (the quick
//                 planner's four questions in one card)
//   ExpGrid       "Every experience in <town>": mood chips, the town pill and
//                 a four-column grid of cards
// The phone keeps QuickPlanner and its own lists.
'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import Img from '@/components/Img'
import RegionPill from '@/components/home/RegionPill'
import { SaveHeart } from '@/components/home/bits'
import { SectionTop } from '@/components/home/WebHome'
import { Button, Card, Chip, Chips, EmptyState, Skeleton } from '@/components/ui'
import { useLang } from '@/lib/i18n-client'
import { useCurrency } from '@/lib/currency'
import { TIMES, TRANSPORTS, shortDuration, type MoodItem, type PlanInput } from '@/lib/plan'

const CREWS: Array<{ n: number; label: (t: ReturnType<typeof useLang>['t']) => string }> = [
  { n: 1, label: t => t('m.qp.justMe') },
  { n: 2, label: () => 'Two of us' },
  { n: 4, label: () => 'The crew (4)' }
]

export function WebPlanPanel({ moods, plan, onBuild, busy }: { moods: MoodItem[]; plan: PlanInput; onBuild: (p: PlanInput) => void; busy?: boolean }) {
  const { t } = useLang()
  const [p, setP] = useState<PlanInput>(plan)
  const set = (patch: Partial<PlanInput>) => setP(x => ({ ...x, ...patch }))
  return (
    <Card className="xw-plan">
      <p className="wh-eyebrow">{t('m.mo.plan')}</p>
      <h2 className="xw-plan-h">Plan my day</h2>
      <p className="ui-small">Four taps. We line up three days that fit.</p>
      <p className="xw-q">{t('m.qp.vibe')}</p>
      <Chips label={t('m.qp.vibe')}>
        {moods.slice(0, 6).map(m => <Chip key={m.id} size="sm" on={p.mood?.id === m.id} onClick={() => set({ mood: p.mood?.id === m.id ? null : { id: m.id, name: m.name } })}>{m.name}</Chip>)}
      </Chips>
      <p className="xw-q">{t('m.qp.howLong')}</p>
      <Chips label={t('m.qp.howLong')}>
        {TIMES.map(x => <Chip key={x.id} size="sm" on={p.time === x.id} onClick={() => set({ time: x.id })}>{t(x.label)}</Chip>)}
      </Chips>
      <p className="xw-q">{t('m.qp.who')}</p>
      <Chips label={t('m.qp.who')}>
        {CREWS.map(c => <Chip key={c.n} size="sm" on={c.n === 4 ? p.crew >= 3 : p.crew === c.n} onClick={() => set({ crew: c.n })}>{c.label(t)}</Chip>)}
      </Chips>
      <p className="xw-q">{t('m.qp.gettingAround')}</p>
      <Chips label={t('m.qp.gettingAround')}>
        {TRANSPORTS.map(x => <Chip key={x.id} size="sm" on={p.transport === x.id} onClick={() => set({ transport: x.id })}>{t(x.label)}</Chip>)}
      </Chips>
      <Button variant="main" size="lg" className="xw-plan-go" loading={busy} onClick={() => onBuild(p)}>Show me 3 days</Button>
    </Card>
  )
}

export interface GridExperience {
  id: string
  name: string
  tagline: string
  price: number
  imageUrl: string
  city: string
  totalMinutes?: number | null
  moods?: Array<{ id: string; name: string }>
  stops?: Array<{ name: string }>
}

export function ExpCard({ e }: { e: GridExperience }) {
  const { format } = useCurrency()
  const mood = e.moods?.[0]?.name
  const line = [e.stops?.length ? `${e.stops.length} stops` : null, shortDuration(e.totalMinutes), e.tagline].filter(Boolean).join(' · ')
  return (
    <Link href={`/experiences/${e.id}`} className="wh-place xw-card">
      <span className="wh-place-img">
        {e.imageUrl && <Img src={e.imageUrl} alt="" width={600} height={420} sizes="300px" />}
        {mood && <span className="xw-tag">{mood}</span>}
        <SaveHeart kind="experiences" id={e.id} className="save-btn xw-heart" size={16} />
      </span>
      <span className="wh-place-t">
        <b>{e.name}</b>
        <small className="xw-line">{line}</small>
        <span className="xw-price"><b>From {format(e.price)}</b> <small>a person</small></span>
      </span>
    </Link>
  )
}

export function ExpGrid({ experiences, moods, town, loading }: { experiences: GridExperience[]; moods: MoodItem[]; town: string; loading: boolean }) {
  const { t } = useLang()
  const [mood, setMood] = useState<string | null>(null)
  const shown = useMemo(() => mood ? experiences.filter(e => e.moods?.some(m => m.id === mood)) : experiences, [experiences, mood])
  return (
    <section className="xw-browse">
      <SectionTop eyebrow="Browse" title={`Every experience in ${town}`} />
      <div className="xw-filter">
        <Chips label="Moods">
          <Chip on={!mood} onClick={() => setMood(null)}>All</Chip>
          {moods.map(m => <Chip key={m.id} on={mood === m.id} onClick={() => setMood(m.id)}>{m.name}</Chip>)}
        </Chips>
        <RegionPill />
      </div>
      {loading ? (
        <div className="wh-grid4">{[0, 1, 2, 3].map(i => <Skeleton key={i} h={300} r={18} />)}</div>
      ) : shown.length === 0 ? (
        <EmptyState icon="compass" title={`Nothing for that mood in ${town} yet`} text="Try another mood, or let us plan the day." action={<Button variant="outline" onClick={() => setMood(null)}>Show all</Button>} />
      ) : (
        <div className="wh-grid4">{shown.map(e => <ExpCard key={e.id} e={e} />)}</div>
      )}
    </section>
  )
}
