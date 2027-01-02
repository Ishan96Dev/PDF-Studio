import type { PDFDocumentProxy } from 'pdfjs-dist'

// The page a destination inside the file points at.
export async function pageOf(doc: PDFDocumentProxy, dest: unknown): Promise<number | undefined> {
  try {
    const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    if (!Array.isArray(target)) return
    const [ref] = target
    const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref)
    if (index >= 0 && index < doc.numPages) return index + 1
  } catch {
    // A broken destination goes nowhere.
  }
}
