import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useState } from 'react'
import type { Size } from './layout'

const BATCH = 100
const known = new WeakMap<PDFDocumentProxy, Size[]>()

const sizeOf = async (doc: PDFDocumentProxy, number: number): Promise<Size> => {
  const { width, height } = (await doc.getPage(number)).getViewport({ scale: 1 })
  return { w: width, h: height }
}

// Every page's size, read and remembered ahead of being shown.
export async function readPageSizes(doc: PDFDocumentProxy, first?: (guess: Size[]) => void): Promise<Size[]> {
  const done = known.get(doc)
  if (done) return done
  const one = await sizeOf(doc, 1)
  const guess = Array.from({ length: doc.numPages }, () => one)
  first?.(guess)
  const all = [one]
  for (let from = 2; from <= doc.numPages && !doc.loadingTask?.destroyed; from += BATCH) {
    const count = Math.min(BATCH, doc.numPages - from + 1)
    const batch = Array.from({ length: count }, (_, i) => sizeOf(doc, from + i).catch(() => one))
    all.push(...(await Promise.all(batch)))
  }
  if (all.length < doc.numPages) return guess
  // The same array if no page differs, so nothing is laid out again.
  const sizes = all.every((size) => size.w === one.w && size.h === one.h) ? guess : all
  known.set(doc, sizes)
  return sizes
}

// Every page's size in points, as the file turns it. The first page stands for
// all of them until the rest have been read.
export function usePageSizes(doc: PDFDocumentProxy): Size[] | null {
  const [read, setRead] = useState<{ doc: PDFDocumentProxy; sizes: Size[] } | null>(null)
  useEffect(() => {
    let left = false
    const show = (sizes: Size[]): void => void (left || setRead({ doc, sizes }))
    readPageSizes(doc, show)
      .then(show)
      // Closing the tab takes the document away mid-read.
      .catch((error) => !left && console.error(error))
    return () => void (left = true)
  }, [doc])
  // Never the sizes of another document.
  return known.get(doc) ?? (read?.doc === doc ? read.sizes : null)
}
