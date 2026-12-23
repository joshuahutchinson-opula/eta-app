// scripts/gen-spec-tests.ts — writes tests/spec-N/<section>.test.ts with one
// it.todo per acceptance checklist item, named with the checklist wording.
// Existing files are never overwritten (they hold real tests); pass --force
// to regenerate an empty file set.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readChecklists } from './spec-checklist'

const force = process.argv.includes('--force')
for (const s of readChecklists()) {
  const dir = join(process.cwd(), 'tests', `spec-${s.spec}`)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${s.slug}.test.ts`)
  if (existsSync(file) && !force) continue
  const body = [
    `// Spec ${s.spec} · ${s.section} — acceptance tests, named exactly as the checklist.`,
    `import { describe, it } from 'vitest'`,
    ``,
    `describe(${JSON.stringify(`Spec ${s.spec} · ${s.section}`)}, () => {`,
    ...s.items.map(i => `  it.todo(${JSON.stringify(i)})`),
    `})`,
    ``,
  ].join('\n')
  writeFileSync(file, body)
  console.log('wrote', file)
}
