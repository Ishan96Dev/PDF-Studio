// Work of the organize area done in the edit worker: no React, no DOM.
import { PDFDocument } from '@cantoo/pdf-lib'
import { openPdf, readSecurity, savePdf } from '../../edit/pdf'
import type { FeatureOps } from '../../edit/types'
import { canvasRecode, compress, type Level } from './core/compress'
import { imagesToPdf } from './core/images'
import { extract, inspect, merge, split, type Input } from './core/merge'
import * as pages from './core/pages'
import { removePassword, setPassword, type Password } from './core/protect'
import { pageNumbers, watermark, type PageNumbers, type Watermark } from './core/stamp'

// Pictures of pages into a document of the same page sizes, protected as the
// document they were drawn from.
async function fromPictures(
  {
    sheets,
    like,
    password,
    owner
  }: { sheets: { jpeg: Uint8Array; width: number; height: number }[]; like: Uint8Array; password?: string; owner?: string },
  doc: PDFDocument
): Promise<Uint8Array> {
  for (const { jpeg, width, height } of sheets) {
    doc.addPage([width, height]).drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width, height })
  }
  const security = await readSecurity(like)
  return savePdf(doc, security && { ...security, ref: null }, password, owner)
}

export const organizeOps: FeatureOps = {
  edits: {
    'organize.deletePages': (doc, op: { pages: number[] }) => {
      pages.deletePages(doc, op.pages)
    },
    'organize.reorder': (doc, op: { order: number[] }) => pages.reorderPages(doc, op.order),
    'organize.duplicate': (doc, op: { pages: number[] }) => pages.duplicatePages(doc, op.pages),
    'organize.insert': async (doc, op: { at: number; source: Uint8Array; password?: string }) => {
      const source = await openPdf(op.source, op.password).catch(() => {
        throw new Error("That file can't be read. If it has a password, remove it first.")
      })
      await pages.insertPages(doc, op.at, source)
    },
    'organize.insertBlank': (doc, op: { at: number; width: number; height: number }) =>
      pages.insertBlank(doc, op.at, op.width, op.height),
    'organize.crop': (doc, op: { pages: number[]; box: pages.Trim }) => pages.cropPages(doc, op.pages, op.box),
    'organize.resize': (doc, op: { pages: number[] } & pages.Resize) => pages.resizePages(doc, op.pages, op),
    'organize.watermark': (doc, op: Watermark & { type: string }) => watermark(doc, op),
    'organize.pageNumbers': (doc, op: PageNumbers & { type: string }) => pageNumbers(doc, op),
    'organize.setPassword': (doc, op: Password) => setPassword(doc, op),
    'organize.removePassword': (doc) => removePassword(doc)
  },
  tasks: {
    'organize.inspect': (args: { bytes: Uint8Array; password?: string }) => inspect(args),
    'organize.merge': ({ inputs }: { inputs: Input[] }, { progress }) => merge(inputs, progress),
    'organize.extract': (args, { progress }) => extract(args, progress),
    'organize.split': (args, { progress }) => split(args, progress),
    'organize.imagesToPdf': (args, { progress }) => imagesToPdf(args, progress),
    'organize.fromPictures': async (args) => fromPictures(args, await PDFDocument.create()),
    'organize.compress': (args: { bytes: Uint8Array; level: Level; password?: string; owner?: string }, { progress }) =>
      compress(args.bytes, args.level, canvasRecode, progress, args.password, args.owner),
    // The first of the chosen pages with the stamp on it, to show before doing it.
    'organize.preview': async ({ bytes, password, page, op }) => {
      const source = await openPdf(bytes, password)
      const one = await pages.pick(source, [page])
      if (op.type === 'organize.watermark') await watermark(one, { ...op, pages: [1] })
      else await pageNumbers(one, { ...op, pages: [1] })
      return one.save()
    }
  }
}
