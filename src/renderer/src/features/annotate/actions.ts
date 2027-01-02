// The changes the tools make, each one undo step.
import { runBusy } from '../../app/busy'
import { applyEdit } from '../../doc/edit'
import type { Session } from '../../doc/session'
import type { EditOp } from '../../edit/types'
import { parsePageRange } from '../../read/pageRange'
import { toast } from '../../ui'
import { asTurn, placeOn, type PageBox, type Point, type Turn } from './geometry'
import { isWinAnsi, type Item, type TextPicture } from './model'
import { useAnnot } from './state'

// Resolves false if the change was not made.
export const change = async (session: Session, label: string, op: EditOp): Promise<boolean> =>
  (await runBusy(label, async (signal, progress) => {
    await applyEdit(session.id, op, { signal, progress })
    return true
  })) === true

export const add = (session: Session, items: Item[]): Promise<boolean> =>
  change(session, 'Adding', { type: 'annotate.add', items })

export async function pageBox(session: Session, page: number): Promise<PageBox> {
  const { view, rotate } = await session.doc.getPage(page)
  const [x0, y0, x1, y1] = view
  return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, turn: asTurn(rotate) }
}

// The pages something placed on `page` goes on, or null after saying why not.
export function pagesFor(session: Session, page: number): number[] | null {
  const { placeOn: where, range } = useAnnot.getState()
  if (where === 'this') return [page]
  const pages = parsePageRange(where === 'all' ? '' : range, session.doc.numPages)
  if (!pages || (where === 'range' && !range.trim())) {
    toast(`Enter pages between 1 and ${session.doc.numPages}, such as 1-3, 5.`, 'error')
    return null
  }
  return pages
}

type Placed = Extract<Item, { kind: 'textbox' | 'mark' | 'image' }>

// Adds something to every page chosen, at the same place as seen.
export async function place(session: Session, item: Placed): Promise<void> {
  const pages = pagesFor(session, item.page)
  if (!pages) return
  const from = await pageBox(session, item.page)
  const items = await Promise.all(
    pages.map(async (page): Promise<Item> => {
      if (page === item.page) return item
      const to = await pageBox(session, page)
      const turn: Turn = asTurn(item.turn + to.turn - from.turn)
      if (item.kind === 'textbox') {
        const [x, y] = item.at
        const spot = placeOn({ x, y, w: 0, h: 0 }, from, to)
        return { ...item, page, turn, at: [spot.x, spot.y] as Point }
      }
      return { ...item, page, turn, rect: placeOn(item.rect, from, to) }
    })
  )
  await add(session, items)
}

// Text in letters the built-in font lacks is drawn here and carried as a picture.
export async function textPicture(text: string, size: number, color: string): Promise<TextPicture | undefined> {
  if (isWinAnsi(text)) return
  const dense = 4
  const lines = text.split('\n')
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const font = `${size * dense}px sans-serif`
  context.font = font
  const w = Math.ceil(Math.max(...lines.map((line) => context.measureText(line).width))) + 4 * dense
  const h = Math.ceil(lines.length * size * 1.4 * dense)
  canvas.width = w
  canvas.height = h
  context.font = font
  context.fillStyle = color
  context.textBaseline = 'middle'
  lines.forEach((line, i) => context.fillText(line, 2 * dense, (i + 0.5) * size * 1.4 * dense))
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The text could not be drawn.')
  return { png: new Uint8Array(await blob.arrayBuffer()), w: w / dense, h: h / dense }
}

// Fixed English, so the built-in font can always write it.
export const dateText = (date: Date): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)

// A PNG says its own size, just after its name.
export function pngSize(png: Uint8Array): [number, number] {
  const view = new DataView(png.buffer, png.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}
