// app/dev/ui — every shared part (components/ui) in every state, for
// checking the design system. Development only: a 404 in production.
import { notFound } from 'next/navigation'
import UiCatalogue from './UiCatalogue'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'ETA · shared parts', robots: { index: false } }

export default function DevUiPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <UiCatalogue />
}
