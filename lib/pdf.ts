// lib/pdf.ts — a plain text PDF (Helvetica, A4, as many pages as needed),
// for documents like the monthly statement. No dependencies: the file is
// written by hand from the PDF 1.4 structure.

const esc = (s: string) => s.replace(/[\\()]/g, c => `\\${c}`).replace(/[^\x20-\x7e]/g, c => ({ '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '·': '-' }[c] ?? '?'))

export interface PdfLine { text: string; bold?: boolean; size?: number; gapBefore?: number }

/** Lays out lines top to bottom, starting a new page when one fills up. Returns the file's bytes. */
export function textPdf(lines: PdfLine[], title = 'ETA'): Buffer {
  const W = 595, H = 842, M = 56
  const pages: string[] = []
  let ops: string[] = []
  let y = H - M
  const flush = () => { pages.push(ops.join('\n')); ops = []; y = H - M }
  for (const l of lines) {
    const size = l.size ?? 10
    y -= (l.gapBefore ?? 0) + size * 1.45
    if (y < M) { flush(); y -= size * 1.45 }
    ops.push(`BT /${l.bold ? 'F2' : 'F1'} ${size} Tf ${M} ${y.toFixed(1)} Td (${esc(l.text)}) Tj ET`)
  }
  flush()
  const objs: string[] = []
  const add = (body: string) => { objs.push(body); return objs.length }
  const catalog = add('') // filled below
  const pagesId = add('')
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const kids: number[] = []
  for (const content of pages) {
    const stream = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`)
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`))
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`
  const info = add(`<< /Title (${esc(title)}) /Producer (ETA) >>`)
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((body, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${body}\nendobj\n` })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
