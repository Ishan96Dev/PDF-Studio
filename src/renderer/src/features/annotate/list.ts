// The annotations and form fields of a document, as PDF.js reads them.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useState } from 'react'
import type { PdfRect } from '../overlay'

export type Found = {
  id: string
  page: number
  subtype: string
  rect: PdfRect
  contents: string
  author: string
  modified: string
  // The id of the comment this answers.
  replyTo?: string
}

export type Widget = {
  id: string
  name: string
  kind: 'text' | 'checkbox' | 'radio' | 'choice'
  rect: PdfRect
  value: string | string[]
  // The value this button gives its field.
  on: string
  options: { value: string; label: string }[]
  multiline: boolean
  multiple: boolean
  readOnly: boolean
  maxLength?: number
  rotation: number
}

type Raw = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const cache = new WeakMap<PDFDocumentProxy, Map<number, Promise<Raw[]>>>()

function raw(doc: PDFDocumentProxy, page: number): Promise<Raw[]> {
  let pages = cache.get(doc)
  if (!pages) cache.set(doc, (pages = new Map()))
  let found = pages.get(page)
  if (!found) pages.set(page, (found = doc.getPage(page).then((p) => p.getAnnotations())))
  return found
}

const rect = ([a, b, c, d]: number[]): PdfRect => ({
  x: Math.min(a, c),
  y: Math.min(b, d),
  w: Math.abs(c - a),
  h: Math.abs(d - b)
})

// "D:20270102153000+05'30'" as 2027-01-02.
const day = (date: unknown): string => {
  const match = typeof date === 'string' ? /^D:(\d{4})(\d\d)(\d\d)/.exec(date) : null
  return match ? `${match[1]}-${match[2]}-${match[3]}` : ''
}

const NOT_COMMENTS = new Set(['Link', 'Popup', 'Widget'])

export async function commentsOn(doc: PDFDocumentProxy, page: number): Promise<Found[]> {
  return (await raw(doc, page))
    .filter((a) => !NOT_COMMENTS.has(a.subtype))
    .map((a) => ({
      id: a.id,
      page,
      subtype: a.subtype,
      rect: rect(a.rect),
      contents: a.contentsObj?.str ?? '',
      author: a.titleObj?.str ?? '',
      modified: day(a.modificationDate),
      replyTo: a.inReplyTo ?? undefined
    }))
}

export async function widgetsOn(doc: PDFDocumentProxy, page: number): Promise<Widget[]> {
  return (await raw(doc, page))
    .filter((a) => a.subtype === 'Widget' && a.fieldName && !a.pushButton && a.fieldType !== 'Sig')
    .map((a) => {
      const kind = a.fieldType === 'Tx' ? 'text' : a.fieldType === 'Ch' ? 'choice' : a.radioButton ? 'radio' : 'checkbox'
      return {
        id: a.id,
        name: a.fieldName,
        kind,
        rect: rect(a.rect),
        value: kind === 'choice' ? ([] as string[]).concat(a.fieldValue ?? []) : String(a.fieldValue ?? ''),
        on: String((kind === 'radio' ? a.buttonValue : a.exportValue) ?? ''),
        options: (a.options ?? []).map((o: Raw) => ({ value: o.exportValue, label: o.displayValue })),
        multiline: !!a.multiLine,
        multiple: !!a.multiSelect,
        readOnly: !!a.readOnly,
        maxLength: a.maxLen || undefined,
        rotation: a.rotation ?? 0
      }
    })
}

// What `read` finds on one page; empty until it has.
export function useOnPage<T>(
  read: (doc: PDFDocumentProxy, page: number) => Promise<T[]>,
  doc: PDFDocumentProxy,
  page: number
): T[] {
  const [items, setItems] = useState<T[]>([])
  useEffect(() => {
    let left = false
    read(doc, page)
      .then((found) => !left && setItems(found))
      .catch((error) => !left && console.error(error))
    return () => void (left = true)
  }, [read, doc, page])
  return items
}

// Every comment of the document, page by page as they are read.
export function useAllComments(doc: PDFDocumentProxy): { items: Found[]; reading: boolean } {
  const [state, setState] = useState<{ items: Found[]; reading: boolean }>({ items: [], reading: true })
  useEffect(() => {
    let left = false
    void (async () => {
      const items: Found[] = []
      for (let page = 1; page <= doc.numPages && !left; page++) {
        const found = await commentsOn(doc, page)
        items.push(...found)
        if (!left && (found.length || page === doc.numPages)) {
          setState({ items: [...items], reading: page < doc.numPages })
        }
      }
    })().catch((error) => !left && console.error(error))
    return () => void (left = true)
  }, [doc])
  return state
}
