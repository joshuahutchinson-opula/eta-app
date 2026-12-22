// scripts/spec-checklist.ts — reads the acceptance test checklists out of
// docs/specs/*.md. Used by gen-spec-tests (to make the test files) and by
// spec-status (to report any checklist item with no test of that name).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface ChecklistSection { spec: number; section: string; slug: string; items: string[] }

const SPECS_DIR = join(process.cwd(), 'docs', 'specs')

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export function readChecklists(): ChecklistSection[] {
  const out: ChecklistSection[] = []
  for (const file of readdirSync(SPECS_DIR).filter(f => /^spec-\d+-.*\.md$/.test(f)).sort()) {
    const spec = Number(file.match(/^spec-(\d+)/)![1])
    const text = readFileSync(join(SPECS_DIR, file), 'utf8')
    const start = text.search(/^## Acceptance tests/im)
    if (start < 0) continue
    const rest = text.slice(start).split('\n').slice(1)
    const end = rest.findIndex(l => /^## /.test(l))
    const lines = end < 0 ? rest : rest.slice(0, end)
    // Specs without sub-headings (Spec 2) get one section named after the spec.
    let current: ChecklistSection | null = null
    const fallback = file.replace(/^spec-\d+-/, '').replace(/\.md$/, '')
    for (const line of lines) {
      const head = line.match(/^\*\*(.+?)\*\*\s*$/)
      if (head) {
        current = { spec, section: head[1], slug: slugify(head[1]), items: [] }
        out.push(current)
        continue
      }
      const item = line.match(/^- \[ \] (.+)$/)
      if (item) {
        if (!current) {
          current = { spec, section: fallback, slug: slugify(fallback), items: [] }
          out.push(current)
        }
        current.items.push(item[1].trim())
      }
    }
  }
  return out
}
