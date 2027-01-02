// The words on each page, read back with PDF.js.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

export async function loadPdfText(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), password, verbosity: 0 }).promise
  const pages: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent()
    pages.push(
      content.items
        .map((item) => ('str' in item ? item.str.trim() : ''))
        .filter(Boolean)
        .join(' ')
    )
  }
  await doc.loadingTask.destroy()
  return pages
}
