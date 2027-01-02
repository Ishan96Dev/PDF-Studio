// Work of the annotate area done in the edit worker: no React, no DOM.
import type { FeatureOps } from '../../edit/types'
import type { PdfRect } from '../overlay'
import type { FieldValue, Item, NewField } from './model'
import { copyAnnot, deleteAnnot, flattenFill, moveAnnot, replyTo } from './pdf/change'
import { addFields, fillFields } from './pdf/form'
import { fontsOf, writeItem } from './pdf/write'

export const annotateOps: FeatureOps = {
  edits: {
    'annotate.add': async (doc, { items }: { items: Item[] }) => {
      const fonts = fontsOf(doc)
      for (const item of items) await writeItem(doc, item, fonts)
    },
    'annotate.delete': (doc, { targets }: { targets: { page: number; id: string }[] }) => {
      for (const { page, id } of targets) deleteAnnot(doc, page, id)
    },
    'annotate.move': (doc, { page, id, rect }: { page: number; id: string; rect: PdfRect }) =>
      moveAnnot(doc, page, id, rect),
    'annotate.reply': (doc, { page, id, text, author }: { page: number; id: string; text: string; author?: string }) =>
      replyTo(doc, page, id, text, author),
    'annotate.copy': (doc, { page, id, pages }: { page: number; id: string; pages: number[] }) =>
      copyAnnot(doc, page, id, pages),
    'annotate.flatten': (doc) => flattenFill(doc),
    'annotate.fill': (doc, { values }: { values: Record<string, FieldValue> }) => fillFields(doc, values),
    'annotate.addFields': (doc, { fields }: { fields: NewField[] }) => addFields(doc, fields)
  }
}
