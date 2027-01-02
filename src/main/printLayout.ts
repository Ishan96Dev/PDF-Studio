import type { WebContentsPrintOptions } from 'electron'
import type { Size } from '../shared/api'

// Left clear on every side, in points: most printers cannot print to the edge of
// the paper.
export const EDGE = 18

// The papers that can be asked for by name, upright, in points.
const PAPERS = [
  { name: 'A4', w: 595.28, h: 841.89 },
  { name: 'Letter', w: 612, h: 792 },
  { name: 'Legal', w: 612, h: 1008 },
  { name: 'A3', w: 841.89, h: 1190.55 },
  { name: 'A5', w: 419.53, h: 595.28 },
  { name: 'A6', w: 297.64, h: 419.53 },
  { name: 'Tabloid', w: 792, h: 1224 }
] as const

// The paper nearest in shape and size to a page, lying the way the page does.
// One sheet size for the whole job: a printer is given one.
export function sheetFor({ w, h }: Size) {
  const [short, long] = [Math.min(w, h), Math.max(w, h)]
  const apart = (paper: Size): number => Math.abs(Math.log(short / paper.w)) + Math.abs(Math.log(long / paper.h))
  const paper = PAPERS.reduce<(typeof PAPERS)[number]>((best, next) => (apart(next) < apart(best) ? next : best), PAPERS[0])
  const landscape = w > h
  return { name: paper.name, landscape, w: landscape ? paper.h : paper.w, h: landscape ? paper.w : paper.h }
}

// Electron takes paper and orientation from these, not from the page's style.
export function printOptions(first: Size): WebContentsPrintOptions {
  const { name, landscape } = sheetFor(first)
  return {
    silent: false,
    printBackground: true,
    margins: { marginType: 'none' },
    pageSize: name,
    landscape
  }
}

// A page as it is drawn on the sheet: whole, inside the edge, never enlarged.
export function fit({ w, h }: Size, sheet: Size): Size {
  const scale = Math.min(1, (sheet.w - 2 * EDGE) / w, (sheet.h - 2 * EDGE) / h)
  return { w: w * scale, h: h * scale }
}

const points = (value: number): string => `${value.toFixed(2)}pt`

// Only numbers and names made here go into these; nothing from a document.
export function pageFiles(sizes: Size[]): { html: string; css: string } {
  const sheet = sheetFor(sizes[0])
  const classes = new Map<string, string>()
  const rules: string[] = []
  const body = sizes.map((size, i) => {
    const drawn = fit(size, sheet)
    const box = `width: ${points(drawn.w)}; height: ${points(drawn.h)}`
    let name = classes.get(box)
    if (!name) {
      name = `s${classes.size}`
      classes.set(box, name)
      rules.push(`.${name} { ${box} }`)
    }
    return `<div><img class="${name}" src="${i + 1}.jpg" alt=""></div>`
  })
  const css = [
    `@page { size: ${points(sheet.w)} ${points(sheet.h)}; margin: 0 }`,
    'html, body { margin: 0; padding: 0 }',
    // A hair short of the paper, or rounding spills onto a blank page.
    `div { display: flex; align-items: center; justify-content: center; overflow: hidden; width: ${points(sheet.w)}; height: ${points(sheet.h - 0.5)}; break-after: page }`,
    'div:last-child { break-after: auto }',
    'img { display: block; flex: none }',
    ...rules
  ].join('\n')
  const policy = "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'"
  const html = [
    '<!doctype html>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<title>PDF Studio</title>',
    '<link rel="stylesheet" href="print.css">',
    ...body
  ].join('\n')
  return { html, css }
}
