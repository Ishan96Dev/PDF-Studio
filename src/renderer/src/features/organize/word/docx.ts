// The blocks of each page as a Word document.
import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from 'docx'
import { pictureType } from '../core/images'
import type { Align, Block, Run } from './layout'

const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT }
const LEVELS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3]
const MARGIN = 54

// Word cannot hold most control characters.
const clean = (text: string): string => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

const runs = (list: Run[]): TextRun[] =>
  list.map(
    (r) => new TextRun({ text: clean(r.text), bold: r.bold, italics: r.italic, size: Math.round(r.size * 2) || 22 })
  )

function child(block: Block, width: number): Paragraph | Table {
  if (block.kind === 'table') {
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: block.rows.map(
        (row) => new TableRow({ children: row.map((cell) => new TableCell({ children: [new Paragraph(clean(cell))] })) })
      )
    })
  }
  if (block.kind === 'image') {
    const s = Math.min(1, width / block.w)
    return new Paragraph({
      children: [
        new ImageRun({
          type: pictureType(block.bytes) === 'jpg' ? 'jpg' : 'png',
          data: block.bytes,
          // Pixels at 96 to the inch.
          transformation: { width: Math.round((block.w * s * 4) / 3), height: Math.round((block.h * s * 4) / 3) }
        })
      ]
    })
  }
  const align: Align = block.align
  return new Paragraph({
    children: runs(block.runs),
    alignment: ALIGN[align],
    ...(block.kind === 'heading' && { heading: LEVELS[block.level - 1] }),
    spacing: { after: 120 }
  })
}

export async function toDocx(pages: Block[][], sizes: { w: number; h: number }[] = []): Promise<Uint8Array> {
  const document = new Document({
    sections: pages.map((blocks, i) => {
      const { w, h } = sizes[i] ?? { w: 595, h: 842 }
      return {
        properties: {
          page: {
            size: { width: Math.round(w * 20), height: Math.round(h * 20) },
            margin: { top: MARGIN * 20, bottom: MARGIN * 20, left: MARGIN * 20, right: MARGIN * 20 }
          }
        },
        children: blocks.length ? blocks.map((block) => child(block, w - 2 * MARGIN)) : [new Paragraph('')]
      }
    })
  })
  return new Uint8Array(await Packer.toArrayBuffer(document))
}
