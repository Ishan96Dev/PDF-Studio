import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useState } from 'react'
import type { Size } from './layout'

const BATCH = 100
const known = new WeakMap<PDFDocumentProxy, Size[]>()

const sizeOf = async (doc: PDFDocumentProxy, number: number): Promise<Size> => {
  const { width, height } = (await doc.getPage(number)).getViewport({ scale: 1 })
  return { w: width, h: height }
}

// Every page's size in points, as the file turns it. The first page stands for
// all of them until the rest have been read.
export function usePageSizes(doc: PDFDocumentProxy): Size[] | null {
  const [sizes, setSizes] = useState(() => known.get(doc) ?? null)
  useEffect(() => {
    if (known.has(doc)) return setSizes(known.get(doc)!)
    let left = false
    void (async () => {
      const first = await sizeOf(doc, 1)
      if (left) return
      const guess = Array.from({ length: doc.numPages }, () => first)
      setSizes(guess)
      const all = [first]
      for (let from = 2; from <= doc.numPages && !left; from += BATCH) {
        const count = Math.min(BATCH, doc.numPages - from + 1)
        const batch = Array.from({ length: count }, (_, i) => sizeOf(doc, from + i).catch(() => first))
        all.push(...(await Promise.all(batch)))
      }
      if (left) return
      // Laid out again only if some page differs.
      const same = all.every((size) => size.w === first.w && size.h === first.h)
      known.set(doc, same ? guess : all)
      if (!same) setSizes(all)
    })().catch((error) => {
      // Closing the tab takes the document away mid-read.
      if (!left) console.error(error)
    })
    return () => void (left = true)
  }, [doc])
  return sizes
}
