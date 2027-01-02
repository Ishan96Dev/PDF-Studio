import type { PDFDocumentProxy } from 'pdfjs-dist'

type Config = Awaited<ReturnType<PDFDocumentProxy['getOptionalContentConfig']>>

// Which layers of a document are shown: one answer for everything that draws it.
const configs = new WeakMap<PDFDocumentProxy, Promise<Config>>()

export function layerConfig(doc: PDFDocumentProxy): Promise<Config> {
  let config = configs.get(doc)
  if (!config) {
    config = doc.getOptionalContentConfig()
    configs.set(doc, config)
    config.catch(() => configs.delete(doc))
  }
  return config
}

// Nothing until the layers have been looked at; PDF.js then draws as the file says.
export const chosenLayers = (doc: PDFDocumentProxy): Promise<Config> | undefined => configs.get(doc)
