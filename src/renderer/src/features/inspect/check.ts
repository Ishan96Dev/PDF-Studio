// The Check task: the file's own details (in the worker) and what its pages
// show compared with the text they hold (here, where pages can be drawn).
import type { Session } from '../../doc/session'
import { runTask } from '../../edit/client'
import { pageGeometry, type PdfRect } from '../overlay'
import { context, pageWords, renderPage } from './canvas'
import { isUniform, type Box } from './image'
import { listed, type Finding, type FindingGroup } from './structure'

export const GROUPS: { id: FindingGroup; title: string }[] = [
  { id: 'hidden', title: 'Hidden text' },
  { id: 'metadata', title: 'Leftover information' },
  { id: 'fonts', title: 'Fonts' },
  { id: 'accessibility', title: 'Accessibility' }
]

// The middle of a word's box, where its letters are, clear of the edges of
// anything drawn around it.
const middle = ({ left, top, width, height }: Box): Box => ({
  left: left + width * 0.05,
  top: top + height * 0.2,
  width: width * 0.9,
  height: height * 0.6
})

export async function checkDocument(
  session: Session,
  signal: AbortSignal,
  progress: (done: number, total: number) => void
): Promise<Finding[]> {
  const { doc, bytes, password } = session
  const structure = await runTask<Finding[]>('inspect.structure', { bytes, password }, { signal })
  const hidden: Finding[] = []
  const wordless: number[] = []
  for (let page = 1; page <= doc.numPages; page++) {
    signal.throwIfAborted()
    progress(page - 1, doc.numPages)
    const words = await pageWords(doc, page)
    if (!words.length) {
      wordless.push(page)
      continue
    }
    const { canvas, viewport } = await renderPage(doc, page, 2, signal)
    const pixels = context(canvas).getImageData(0, 0, canvas.width, canvas.height).data
    const view = pageGeometry(viewport)
    const rects: PdfRect[] = []
    const unseen: string[] = []
    let dark = 0
    for (const word of words) {
      // A dash or a dot can fill its box with one colour by itself.
      if (!/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(word.text)) continue
      const flat = word.rects
        .map((rect) => ({ rect, seen: isUniform(pixels, canvas.width, canvas.height, middle(view.toViewRect(rect))) }))
        .filter((r) => r.seen?.uniform)
      if (!flat.length) continue
      rects.push(...flat.map((f) => f.rect))
      unseen.push(word.text)
      if (flat[0].seen!.level < 110) dark++
    }
    canvas.width = 0
    if (!unseen.length) continue
    const sample = unseen.join(' ')
    hidden.push({
      id: `hidden-${page}`,
      group: 'hidden',
      severity: 'problem',
      title: `${unseen.length} hidden ${unseen.length === 1 ? 'word' : 'words'} on page ${page}`,
      detail:
        `${dark * 2 > unseen.length ? 'A solid box or shape covers this text' : 'This text cannot be seen (it is invisible, white, on a switched-off layer or under a pale box)'}, ` +
        `but it is still in the file and can be copied out: "${sample.length > 300 ? `${sample.slice(0, 300)}…` : sample}". ` +
        'Drawing over text does not remove it. Use Redact in Protect.',
      page,
      rects
    })
  }
  progress(doc.numPages, doc.numPages)
  if (wordless.length) {
    structure.push({
      id: 'no-text',
      group: 'accessibility',
      severity: 'problem',
      title: `${wordless.length} ${wordless.length === 1 ? 'page has' : 'pages have'} no text`,
      detail:
        `Page ${listed(wordless.map(String), 12)}. If these are scans or pictures of text, they cannot be searched, ` +
        'selected or read aloud. Make them searchable in Scan.',
      page: wordless[0]
    })
  }
  return [...hidden, ...structure]
}

const SEVERITY = { problem: 'Problem', warning: 'Warning', note: 'Note' }

export function report(name: string, findings: Finding[]): string {
  const sections = GROUPS.map(({ id, title }) => {
    const mine = findings.filter((f) => f.group === id)
    const body = mine.length
      ? mine.map((f) => `- [${SEVERITY[f.severity]}] ${f.title}\n  ${f.detail}`).join('\n')
      : '- Nothing found.'
    return `${title}\n${body}`
  })
  return `Check of ${name}\n\n${sections.join('\n\n')}\n`
}
