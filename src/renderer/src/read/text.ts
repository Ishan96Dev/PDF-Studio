import type { PDFDocumentProxy } from 'pdfjs-dist'

// The text of a page, and where in it each piece PDF.js found begins. The text
// layer has one element per piece, which is how a match is found on the page.
export type PageText = { text: string; starts: number[] }

export const NO_TEXT = 'No searchable text in this file.'

// Read once for each document, page by page, and gone with it.
const cache = new WeakMap<PDFDocumentProxy, Promise<PageText>[]>()

async function readPage(doc: PDFDocumentProxy, number: number): Promise<PageText> {
  const { items } = await (await doc.getPage(number)).getTextContent()
  const starts: number[] = []
  let text = ''
  for (const item of items) {
    if (!('str' in item)) continue
    starts.push(text.length)
    text += item.hasEOL ? `${item.str}\n` : item.str
  }
  return { text, starts }
}

// Every page's text. Stops when the signal says so or the document is closed;
// what has been read is kept for next time.
export async function readPages(
  doc: PDFDocumentProxy,
  signal?: AbortSignal,
  progress?: (done: number) => void
): Promise<PageText[]> {
  let known = cache.get(doc)
  if (!known) cache.set(doc, (known = []))
  const stop = (): void => {
    signal?.throwIfAborted()
    if (doc.loadingTask.destroyed) throw new DOMException('The document was closed.', 'AbortError')
  }
  const pages: PageText[] = []
  let rested = performance.now()
  for (let i = 0; i < doc.numPages; i++) {
    stop()
    // A page that cannot be read has no text; it is tried again another time.
    known[i] ??= readPage(doc, i + 1).catch((error) => {
      delete known[i]
      stop()
      console.error(error)
      return { text: '', starts: [] }
    })
    pages.push(await known[i])
    progress?.(i + 1)
    // Lets the window draw and answer between batches.
    if (performance.now() - rested > 40) {
      await new Promise((resolve) => setTimeout(resolve))
      rested = performance.now()
    }
  }
  return pages
}

export const hasText = (pages: PageText[]): boolean => pages.some((page) => page.text.trim())
