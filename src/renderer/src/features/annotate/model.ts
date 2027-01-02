// What can be put on a page. The page builds these; the worker writes them into
// the file as real annotations.
import type { PdfRect } from '../overlay'
import type { Point, Shape, Turn } from './geometry'

type Common = {
  // From 1.
  page: number
  // #RRGGBB
  color: string
  author?: string
}

// Text drawn by the page for letters the built-in PDF font has none of.
export type TextPicture = { png: Uint8Array; w: number; h: number }

export type Item = Common &
  (
    | { kind: 'highlight' | 'underline' | 'strikeout'; turn: Turn; quads: PdfRect[]; text?: string }
    | { kind: 'note'; turn: Turn; at: Point; text: string }
    // `at` is the top left of the box as seen. `fill` marks what Fill & sign wrote.
    | { kind: 'textbox'; turn: Turn; at: Point; text: string; size: number; image?: TextPicture; fill?: boolean }
    | { kind: 'ink'; paths: Point[][]; width: number }
    | { kind: 'square' | 'circle'; rect: PdfRect; width: number }
    | { kind: 'line' | 'arrow'; from: Point; to: Point; width: number }
    | { kind: 'stamp'; turn: Turn; at: Point; label: string; date?: string }
    | { kind: 'mark'; turn: Turn; rect: PdfRect; mark: 'tick' | 'cross' | 'dot' }
    | { kind: 'image'; turn: Turn; rect: PdfRect; png: Uint8Array; subject: 'signature' | 'initials' }
    | { kind: 'measure'; turn: Turn; shape: Shape; points: Point[]; label: string; width: number }
  )

export type NewField = { page: number; rect: PdfRect; type: 'text' | 'checkbox'; turn: Turn }

export type FieldValue = string | boolean | string[]

// Marks what Fill & sign put on a page, which "make permanent" burns in.
export const FILL_MARK = 'studio-fill-'

export const NOT_LATIN = "This has letters the built-in PDF font can't draw. Only Latin letters can be used here."

// The letters of Windows-1252, which is what the built-in PDF fonts can draw.
export const isWinAnsi = (text: string): boolean =>
  /^[\t\n\r\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/.test(text)
