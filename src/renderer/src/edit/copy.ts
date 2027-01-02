// Copying pages, within a document or into another, without taking along what
// belongs to the pages left behind.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  PDFRef,
  PDFString,
  type PDFObject
} from '@cantoo/pdf-lib'
import { drawnFrom, trimResources } from '../features/protect/pdfpage'
import { destinationOf } from './scrub'

const name = PDFName.of

const refsIn = (value: PDFObject | undefined): PDFRef[] =>
  value instanceof PDFArray ? value.asArray().filter((a): a is PDFRef => a instanceof PDFRef) : []

const textOf = (value: PDFObject | undefined): string =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : ''

// Copies of the source's pages at these indices, ready to be added to `dest`.
export async function copyPagesInto(dest: PDFDocument, source: PDFDocument, indices: number[]): Promise<PDFPage[]> {
  await source.flush()
  const within = dest === source
  const pages = source.getPages()
  const copier = PDFObjectCopier.for(source.context, dest.context)
  // What a reference of the source becomes. Set ahead, so that nothing is
  // followed that should not be.
  const known = (copier as unknown as { traversedObjects: Map<PDFObject, PDFObject> }).traversedObjects
  const made = new Map<number, PDFRef>(indices.map((i) => [i, dest.context.nextRef()]))

  const form = source.catalog.lookup(name('AcroForm'))
  pages.forEach((page, i) => known.set(page.ref, within ? page.ref : (made.get(i) ?? PDFNull)))
  if (!within) {
    const wanted = new Set(indices.flatMap((i) => refsIn(pages[i].node.lookup(name('Annots')))))
    pages.forEach((page, i) => {
      if (made.has(i)) return
      for (const ref of refsIn(page.node.lookup(name('Annots')))) if (!wanted.has(ref)) known.set(ref, PDFNull)
    })
    // Fields with no widget among these pages stay behind, with their values.
    const visited = new Set<PDFRef>()
    const live = (ref: PDFRef): boolean => {
      if (visited.has(ref)) return false
      visited.add(ref)
      const dict = source.context.lookup(ref)
      const kids = dict instanceof PDFDict ? refsIn(dict.lookup(name('Kids'))) : []
      const alive = kids.map(live).some(Boolean) || wanted.has(ref)
      if (!alive) known.set(ref, PDFNull)
      return alive
    }
    if (form instanceof PDFDict) refsIn(form.lookup(name('Fields'))).forEach(live)
  }

  const copies = indices.map((i) => {
    const leaf = copier.copy(pages[i].node)
    const ref = made.get(i)!
    dest.context.assign(ref, leaf)
    return PDFPage.of(leaf as PDFPageLeaf, ref, dest)
  })
  if (within) return copies

  const roots = new Set<PDFRef>()
  copies.forEach((copy, n) => {
    const node = copy.node
    for (const key of ['B', 'StructParents', 'PieceInfo']) node.delete(name(key))
    const from = pages[indices[n]].node.lookup(name('Annots'))
    const annots = node.lookup(name('Annots'))
    if (!(annots instanceof PDFArray) || !(from instanceof PDFArray)) return
    for (let i = annots.size() - 1; i >= 0; i--) {
      const annot = annots.lookup(i)
      const original = from.lookup(i)
      if (!(annot instanceof PDFDict) || !(original instanceof PDFDict)) continue
      const subtype = annot.get(name('Subtype'))
      if (subtype === name('Link')) {
        const to = destinationOf(source, original)
        if (!to) continue
        const target = known.get(to.get(0))
        if (!(target instanceof PDFRef)) annots.remove(i)
        else {
          const rest = to.asArray().slice(1).map((value) => copier.copy(value))
          annot.set(name('Dest'), dest.context.obj([target, ...rest]))
          annot.delete(name('A'))
        }
      } else if (subtype === name('Widget')) {
        const widget = annots.get(i)
        // A widget written in place can be no field of the form.
        if (!(widget instanceof PDFRef)) continue
        let ref: PDFRef = widget
        const seen = new Set<PDFRef>()
        while (!seen.has(ref)) {
          seen.add(ref)
          const dict = dest.context.lookup(ref, PDFDict)
          // A signature is of the file it was made in, and means nothing here.
          if (dict.get(name('FT')) === name('Sig')) dict.delete(name('V'))
          const kids = dict.lookup(name('Kids'))
          if (kids instanceof PDFArray) {
            for (let k = kids.size() - 1; k >= 0; k--) if (kids.get(k) === PDFNull) kids.remove(k)
          }
          const parent = dict.get(name('Parent'))
          if (!(parent instanceof PDFRef)) break
          ref = parent
        }
        roots.add(ref)
      }
    }
  })
  if (roots.size && form instanceof PDFDict) addFields(dest, [...roots], form, copier)
  // A page that cannot be read keeps its whole list, which must then hold
  // nothing of the pages left behind.
  if (indices.length < pages.length) {
    const theirs = new Set<PDFObject>()
    pages.forEach((page, i) => {
      if (!made.has(i)) drawnFrom(page.node.Resources(), theirs)
    })
    copies.forEach((copy, n) => {
      if (trimResources(copy)) return
      if (![...drawnFrom(pages[indices[n]].node.Resources())].some((thing) => theirs.has(thing))) return
      throw new Error(
        `Page ${indices[n] + 1} cannot be read and shares pictures and fonts with other pages, so it cannot be taken out on its own.`
      )
    })
  }
  return copies
}

// Enters the copied fields in the form of `dest`, renaming those whose name is
// taken.
function addFields(dest: PDFDocument, roots: PDFRef[], from: PDFDict, copier: PDFObjectCopier): void {
  const { context } = dest
  const form = dest.catalog.getOrCreateAcroForm().dict
  let fields = form.lookup(name('Fields'))
  if (!(fields instanceof PDFArray)) form.set(name('Fields'), (fields = context.obj([])))
  const list = fields as PDFArray
  const taken = new Set(list.asArray().map((ref) => textOf(context.lookup(ref, PDFDict).lookup(name('T')))))
  for (const ref of roots) {
    const dict = context.lookup(ref, PDFDict)
    const own = textOf(dict.lookup(name('T')))
    if (taken.has(own)) {
      let n = 2
      while (taken.has(`${own}_${n}`)) n++
      dict.set(name('T'), PDFHexString.fromText(`${own}_${n}`))
    }
    taken.add(textOf(dict.lookup(name('T'))))
    list.push(ref)
  }
  for (const key of ['DA', 'Q', 'NeedAppearances']) {
    const value = from.lookup(name(key))
    if (value && !form.has(name(key))) form.set(name(key), copier.copy(value))
  }
  const resources = from.lookup(name('DR'))
  if (!(resources instanceof PDFDict)) return
  const copied = copier.copy(resources)
  const held = form.lookup(name('DR'))
  if (!(held instanceof PDFDict)) return void form.set(name('DR'), copied)
  // Fonts and the like are added under names not yet in use.
  for (const [group, entries] of copied.entries()) {
    const theirs = context.lookup(entries)
    const ours = held.lookup(group as PDFName)
    if (!(ours instanceof PDFDict)) held.set(group, entries)
    else if (theirs instanceof PDFDict) {
      for (const [key, value] of theirs.entries()) if (!ours.has(key)) ours.set(key, value)
    }
  }
}
