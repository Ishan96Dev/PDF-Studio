// Writes items into a document as annotations, each with its own appearance so
// that every viewer draws it the same. Runs in the worker.
import {
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
  type PDFRef
} from '@cantoo/pdf-lib'
import type { PdfRect } from '../../overlay'
import { boundsOf, boxAt, distance, quadOf, visualSize, type Point, type Turn } from '../geometry'
import { FILL_MARK, isWinAnsi, NOT_LATIN, type Item } from '../model'

export const n = (value: number): string => String(Number(value.toFixed(3)))
const nums = (values: number[]): string => values.map(n).join(' ')

const rgbOf = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255 || 0)

// Turns what is drawn upright so that it reads upright on a turned page.
export const MATRIX: Record<Turn, number[]> = {
  0: [1, 0, 0, 1, 0, 0],
  90: [0, 1, -1, 0, 0, 0],
  180: [-1, 0, 0, -1, 0, 0],
  270: [0, -1, 1, 0, 0, 0]
}

export type Fonts = { plain(): Promise<PDFFont>; bold(): Promise<PDFFont> }

// Embedded only if something is written with them.
export function fontsOf(doc: PDFDocument): Fonts {
  let plain: Promise<PDFFont> | undefined
  let bold: Promise<PDFFont> | undefined
  return {
    plain: () => (plain ??= doc.embedFont(StandardFonts.Helvetica)),
    bold: () => (bold ??= doc.embedFont(StandardFonts.HelveticaBold))
  }
}

// The encoder would quietly write something else for a letter it lacks.
const hex = (font: PDFFont, text: string): string => {
  if (!isWinAnsi(text)) throw new Error(NOT_LATIN)
  return font.encodeText(text).toString()
}

export const newName = (prefix = 'studio-'): string =>
  prefix + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

type Appearance = { box: PdfRect; content: string; turn?: Turn; resources?: Record<string, unknown> }

// Content is drawn in page space over `box`, or, given a turn, upright from the
// bottom left of a box as it is seen.
export function appearance(doc: PDFDocument, { box, content, turn, resources }: Appearance): PDFRef {
  const [w, h] = turn === undefined ? [box.w, box.h] : visualSize(box, turn)
  const bbox = turn === undefined ? [box.x, box.y, box.x + w, box.y + h] : [0, 0, w, h]
  const stream = doc.context.flateStream(content, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: bbox,
    Matrix: MATRIX[turn ?? 0],
    Resources: doc.context.obj((resources ?? {}) as never)
  })
  return doc.context.register(stream)
}

const roundPen = (color: number[], width: number): string => `${nums(color)} RG ${n(width)} w 1 J 1 j\n`
const path = (points: readonly Point[]): string => points.map((p, i) => `${nums(p)} ${i ? 'l' : 'm'}`).join(' ')

// A circle or ellipse filling a box, in four curves.
export function ellipse({ x, y, w, h }: PdfRect): string {
  const k = 0.5523
  const [rx, ry] = [w / 2, h / 2]
  const [cx, cy] = [x + rx, y + ry]
  return [
    `${nums([cx + rx, cy])} m`,
    `${nums([cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry])} c`,
    `${nums([cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy])} c`,
    `${nums([cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry])} c`,
    `${nums([cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy])} c`,
    'h'
  ].join('\n')
}

type Made = {
  subtype: string
  rect: PdfRect
  ap: PDFRef
  extra?: Record<string, unknown>
  contents?: string
  // FreeText reads /C as the colour behind the text, so it is left out there.
  noColor?: boolean
  name?: string
}

const STROKE_PAD = 2

async function build(doc: PDFDocument, item: Item, fonts: Fonts): Promise<Made> {
  const color = rgbOf(item.color)
  const fill = `${nums(color)} rg\n`

  switch (item.kind) {
    case 'highlight':
    case 'underline':
    case 'strikeout': {
      const quads = item.quads.map((r) => quadOf(r, item.turn))
      const points = quads.flatMap((q) => [0, 2, 4, 6].map((i): Point => [q[i], q[i + 1]]))
      const rect = boundsOf(points, 1)
      const content = quads
        .map(([ax, ay, bx, by, cx, cy, dx, dy]) => {
          if (item.kind === 'highlight') return `${fill}${path([[ax, ay], [bx, by], [dx, dy], [cx, cy]])} h f`
          // So far up from the bottom of the letters towards the top.
          const up = item.kind === 'underline' ? 0.08 : 0.45
          const high = distance([ax, ay], [cx, cy])
          const at = (x0: number, y0: number, x1: number, y1: number): Point => [x0 + (x1 - x0) * up, y0 + (y1 - y0) * up]
          return `${roundPen(color, Math.max(0.6, high * 0.07))}${path([at(cx, cy, ax, ay), at(dx, dy, bx, by)])} S`
        })
        .join('\n')
      const highlight = item.kind === 'highlight'
      return {
        subtype: { highlight: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut' }[item.kind],
        rect,
        ap: appearance(doc, {
          box: rect,
          content: highlight ? `/G gs\n${content}` : content,
          resources: highlight ? { ExtGState: { G: { Type: 'ExtGState', BM: 'Multiply' } } } : undefined
        }),
        extra: { QuadPoints: quads.flat() },
        contents: item.text
      }
    }

    case 'note': {
      const rect = boxAt(item.at, 20, 20, item.turn)
      const content = `${fill}0.2 G 1 w 0.5 0.5 19 19 re B\n${[5, 9, 13].map((y) => `4 ${y + 1} m 16 ${y + 1} l`).join(' ')} S`
      return {
        subtype: 'Text',
        rect,
        ap: appearance(doc, { box: rect, content, turn: item.turn }),
        extra: { Name: 'Comment', Open: false },
        contents: item.text
      }
    }

    case 'textbox': {
      const pad = 2
      const leading = item.size * 1.2
      let w: number
      let h: number
      let content: string
      let resources: Record<string, unknown>
      if (item.image) {
        ;({ w, h } = item.image)
        const image = await doc.embedPng(item.image.png)
        content = `q ${n(w)} 0 0 ${n(h)} 0 0 cm /I Do Q`
        resources = { XObject: { I: image.ref } }
      } else {
        const font = await fonts.plain()
        const lines = item.text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n')
        const encoded = lines.map((line) => hex(font, line))
        w = Math.max(item.size, ...lines.map((line) => font.widthOfTextAtSize(line, item.size))) + pad * 2
        h = lines.length * leading + pad * 2
        content = `BT /F ${n(item.size)} Tf ${fill}${encoded
          .map((line, i) => `1 0 0 1 ${pad} ${n(h - pad - item.size - i * leading)} Tm ${line} Tj`)
          .join('\n')} ET`
        resources = { Font: { F: font.ref } }
      }
      const rect = boxAt(item.at, w, h, item.turn)
      return {
        subtype: 'FreeText',
        rect,
        ap: appearance(doc, { box: rect, content, turn: item.turn, resources }),
        extra: { DA: PDFString.of(`${nums(color)} rg /Helv ${n(item.size)} Tf`), BS: { W: 0 } },
        contents: item.text,
        noColor: true,
        name: item.fill ? newName(FILL_MARK) : undefined
      }
    }

    case 'ink': {
      const rect = boundsOf(item.paths.flat(), item.width + STROKE_PAD)
      // A single point is a dot.
      const content = roundPen(color, item.width) + item.paths.map((p) => `${path(p.length > 1 ? p : [p[0], p[0]])} S`).join('\n')
      return {
        subtype: 'Ink',
        rect,
        ap: appearance(doc, { box: rect, content }),
        extra: { InkList: item.paths.map((p) => p.flat()), BS: { W: item.width } }
      }
    }

    case 'square':
    case 'circle': {
      const { rect, width } = item
      const inner = { x: rect.x + width / 2, y: rect.y + width / 2, w: rect.w - width, h: rect.h - width }
      const shape = item.kind === 'square' ? `${nums([inner.x, inner.y, inner.w, inner.h])} re` : ellipse(inner)
      return {
        subtype: item.kind === 'square' ? 'Square' : 'Circle',
        rect,
        ap: appearance(doc, { box: rect, content: `${roundPen(color, width)}${shape} S` }),
        extra: { BS: { W: width } }
      }
    }

    case 'line':
    case 'arrow': {
      const { from, to, width } = item
      const head = Math.max(8, width * 4)
      const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
      const wing = (turn: number): Point => [to[0] - head * Math.cos(angle + turn), to[1] - head * Math.sin(angle + turn)]
      const arrow = item.kind === 'arrow' ? ` ${path([wing(0.45), to, wing(-0.45)])} S` : ''
      const rect = boundsOf([from, to], head + STROKE_PAD)
      return {
        subtype: 'Line',
        rect,
        ap: appearance(doc, { box: rect, content: `${roundPen(color, width)}${path([from, to])} S${arrow}` }),
        extra: {
          L: [...from, ...to],
          BS: { W: width },
          ...(item.kind === 'arrow' && { LE: ['None', 'OpenArrow'] })
        }
      }
    }

    case 'stamp': {
      const bold = await fonts.bold()
      const plain = await fonts.plain()
      const label = hex(bold, item.label)
      const labelW = bold.widthOfTextAtSize(item.label, 18)
      const dateW = item.date ? plain.widthOfTextAtSize(item.date, 10) : 0
      const w = Math.max(labelW, dateW) + 24
      const h = item.date ? 44 : 30
      const rect = boxAt(item.at, w, h, item.turn)
      let content = `${nums(color)} RG ${fill}2 w 1 j 2 2 ${n(w - 4)} ${n(h - 4)} re S\n`
      content += `BT /B 18 Tf 1 0 0 1 ${n((w - labelW) / 2)} ${item.date ? 21 : 9} Tm ${label} Tj`
      if (item.date) content += ` /F 10 Tf 1 0 0 1 ${n((w - dateW) / 2)} 8 Tm ${hex(plain, item.date)} Tj`
      return {
        subtype: 'Stamp',
        rect,
        ap: appearance(doc, {
          box: rect,
          content: `${content} ET`,
          turn: item.turn,
          resources: { Font: { B: bold.ref, F: plain.ref } }
        }),
        extra: { Name: item.label.replace(/\W/g, '') || 'Stamp' },
        contents: item.date ? `${item.label} ${item.date}` : item.label
      }
    }

    case 'mark': {
      const [w, h] = visualSize(item.rect, item.turn)
      const pen = roundPen(color, Math.max(1, Math.min(w, h) * 0.13))
      const content =
        item.mark === 'dot'
          ? `${fill}${ellipse({ x: w * 0.2, y: h * 0.2, w: w * 0.6, h: h * 0.6 })} f`
          : item.mark === 'tick'
            ? `${pen}${path([[w * 0.12, h * 0.52], [w * 0.4, h * 0.2], [w * 0.88, h * 0.82]])} S`
            : `${pen}${path([[w * 0.18, h * 0.18], [w * 0.82, h * 0.82]])} ${path([[w * 0.18, h * 0.82], [w * 0.82, h * 0.18]])} S`
      return {
        subtype: 'Stamp',
        rect: item.rect,
        ap: appearance(doc, { box: item.rect, content, turn: item.turn }),
        extra: { Name: 'Mark' },
        contents: { tick: 'Tick', cross: 'Cross', dot: 'Dot' }[item.mark],
        name: newName(FILL_MARK)
      }
    }

    case 'image': {
      const image = await doc.embedPng(item.png)
      const [w, h] = visualSize(item.rect, item.turn)
      return {
        subtype: 'Stamp',
        rect: item.rect,
        ap: appearance(doc, {
          box: item.rect,
          content: `q ${n(w)} 0 0 ${n(h)} 0 0 cm /I Do Q`,
          turn: item.turn,
          resources: { XObject: { I: image.ref } }
        }),
        extra: { Name: 'Signature' },
        contents: item.subject === 'initials' ? 'Initials' : 'Signature',
        name: newName(FILL_MARK)
      }
    }

    case 'measure': {
      const font = await fonts.plain()
      const { points, shape, width } = item
      const label = hex(font, item.label)
      const size = 9
      const labelW = font.widthOfTextAtSize(item.label, size) + 6
      // The label sits in the middle: of the line, of the longest side, or of the area.
      let at: Point
      if (shape === 'area') {
        at = [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length) as Point
      } else {
        let longest = 1
        for (let i = 2; i < points.length; i++) {
          if (distance(points[i - 1], points[i]) > distance(points[longest - 1], points[longest])) longest = i
        }
        at = [(points[longest - 1][0] + points[longest][0]) / 2, (points[longest - 1][1] + points[longest][1]) / 2]
      }
      const rect = boundsOf([...points, [at[0] - labelW, at[1] - labelW], [at[0] + labelW, at[1] + labelW]], 6)
      const closed = shape === 'area' ? ' h' : ''
      const dots = points.map((p) => ellipse({ x: p[0] - 2, y: p[1] - 2, w: 4, h: 4 })).join('\n')
      const [a, b, c, d] = MATRIX[item.turn]
      const content = [
        shape === 'area' ? `q /G gs ${fill}${path(points)} h f Q` : '',
        `${roundPen(color, width)}${path(points)}${closed} S`,
        `${fill}${dots} f`,
        `q ${a} ${b} ${c} ${d} ${nums(at)} cm`,
        `1 1 1 rg ${nums([-labelW / 2, -7, labelW, 14])} re f`,
        `BT /F ${size} Tf ${fill}1 0 0 1 ${n(-labelW / 2 + 3)} -3 Tm ${label} Tj ET`,
        'Q'
      ].join('\n')
      return {
        subtype: { distance: 'Line', perimeter: 'PolyLine', area: 'Polygon' }[shape],
        rect,
        ap: appearance(doc, {
          box: rect,
          content,
          resources: { Font: { F: font.ref }, ExtGState: { G: { Type: 'ExtGState', ca: 0.18 } } }
        }),
        extra: shape === 'distance' ? { L: points.flat(), BS: { W: width } } : { Vertices: points.flat(), BS: { W: width } },
        contents: item.label,
        name: newName('studio-measure-')
      }
    }
  }
}

// The parts every annotation carries.
export function register(doc: PDFDocument, page: PDFPage, made: Made, color: string, author?: string): PDFRef {
  const { x, y, w, h } = made.rect
  const dict = doc.context.obj({
    Type: 'Annot',
    Subtype: made.subtype,
    Rect: [x, y, x + w, y + h],
    F: 4,
    P: page.ref,
    NM: PDFString.of(made.name ?? newName()),
    M: PDFString.fromDate(new Date()),
    AP: { N: made.ap },
    ...(made.extra as object)
  })
  if (!made.noColor) dict.set(PDFName.of('C'), doc.context.obj(rgbOf(color)))
  if (made.contents) dict.set(PDFName.of('Contents'), PDFHexString.fromText(made.contents))
  if (author) dict.set(PDFName.of('T'), PDFHexString.fromText(author))
  const ref = doc.context.register(dict)
  page.node.addAnnot(ref)
  return ref
}

export async function writeItem(doc: PDFDocument, item: Item, fonts: Fonts): Promise<PDFRef> {
  const page = doc.getPage(item.page - 1)
  return register(doc, page, await build(doc, item, fonts), item.color, item.author)
}
