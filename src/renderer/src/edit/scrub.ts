// A page that has left the page tree must leave the file: whatever still points
// at it (links, bookmarks, fields, names, the structure tree) is taken out, so
// that nothing keeps it reachable.
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  PDFStream,
  PDFString,
  PDFHexString,
  type PDFDocument,
  type PDFObject
} from '@cantoo/pdf-lib'
import { drawnFrom, SPOKEN, trimResources } from '../features/protect/pdfpage'

const name = PDFName.of

const annotRefs = (node: PDFDict): PDFRef[] => {
  const annots = node.lookup(name('Annots'))
  return annots instanceof PDFArray ? annots.asArray().filter((a): a is PDFRef => a instanceof PDFRef) : []
}

// The explicit destination a name stands for, if the document has it.
export function namedDestination(doc: PDFDocument, wanted: PDFObject): PDFArray | undefined {
  const key =
    wanted instanceof PDFName ? wanted.decodeText() : wanted instanceof PDFString || wanted instanceof PDFHexString ? wanted.decodeText() : undefined
  if (key === undefined) return
  const unwrap = (value: PDFObject | undefined): PDFArray | undefined => {
    const found = value instanceof PDFDict ? value.lookup(name('D')) : value
    return found instanceof PDFArray ? found : undefined
  }
  const old = doc.catalog.lookup(name('Dests'))
  if (old instanceof PDFDict) {
    for (const [k, v] of old.entries()) if (k.decodeText() === key) return unwrap(doc.context.lookup(v))
  }
  const names = doc.catalog.lookup(name('Names'))
  const seen = new Set<PDFObject>()
  const search = (node: PDFObject | undefined): PDFArray | undefined => {
    if (!(node instanceof PDFDict) || seen.has(node)) return
    seen.add(node)
    const pairs = node.lookup(name('Names'))
    if (pairs instanceof PDFArray) {
      for (let i = 0; i + 1 < pairs.size(); i += 2) {
        const k = pairs.lookup(i)
        if ((k instanceof PDFString || k instanceof PDFHexString) && k.decodeText() === key) return unwrap(pairs.lookup(i + 1))
      }
    }
    const kids = node.lookup(name('Kids'))
    if (kids instanceof PDFArray) {
      for (let i = 0; i < kids.size(); i++) {
        const found = search(kids.lookup(i))
        if (found) return found
      }
    }
    return
  }
  return names instanceof PDFDict ? search(names.lookup(name('Dests'))) : undefined
}

// Where a link, bookmark or action leads, as a destination array.
export function destinationOf(doc: PDFDocument, dict: PDFDict): PDFArray | undefined {
  let dest = dict.lookup(name('Dest'))
  if (!dest) {
    const action = dict.lookup(name('A'))
    if (action instanceof PDFDict && action.lookup(name('S')) === name('GoTo')) dest = action.lookup(name('D'))
  }
  if (!dest) return
  return dest instanceof PDFArray ? dest : namedDestination(doc, dest)
}

// The pages as they were before an edit. pdf-lib forgets a page it removes, so
// what was on it has to be noted first.
export const pagesOf = (doc: PDFDocument): Map<PDFRef, PDFDict> =>
  new Map(doc.getPages().map((page) => [page.ref, page.node as PDFDict]))

export function scrub(doc: PDFDocument, before: Map<PDFRef, PDFDict> = new Map()): void {
  const { context } = doc
  const live = new Set(doc.getPages().map((page) => page.ref))
  const dead = new Map<PDFRef, PDFDict>()
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(name('Type')) === name('Page') && !live.has(ref)) dead.set(ref, object)
  }
  for (const [ref, node] of before) if (!live.has(ref)) dead.set(ref, node)
  if (dead.size) unlink(doc, dead)
  unshare(doc, dead)
}

// A list on the page tree keeps what any page ever drew. Each page is given its
// own, cut down to what it draws, and the shared ones go.
function unshare(doc: PDFDocument, dead: Map<PDFRef, PDFDict>): void {
  const removed = dead.size > 0
  const root = doc.catalog.Pages() as PDFDict
  const shared = [root, ...doc.context.enumerateIndirectObjects().map(([, object]) => object)].filter(
    (node): node is PDFDict =>
      node instanceof PDFDict && (node === root || node.get(name('Type')) === name('Pages')) && node.has(name('Resources'))
  )
  // Lists shared between pages directly would keep a removed page's things too.
  if (!shared.length && !removed) return
  // What a removed page could draw with.
  const theirs = new Set<PDFObject>()
  if (removed) for (const node of [...shared, ...dead.values()]) drawnFrom(node.lookup(name('Resources')), theirs)
  doc.getPages().forEach((page, i) => {
    const inherited = page.node.Resources()
    if (trimResources(page)) return
    // What it has now: the whole list if its own content could not be read.
    if ([...drawnFrom(page.node.Resources())].some((thing) => theirs.has(thing))) {
      throw new Error(
        `Page ${i + 1} cannot be read and shares pictures and fonts with a removed page, so that page cannot be deleted.`
      )
    }
    // Otherwise it keeps the whole list, now as its own.
    if (inherited && !page.node.has(name('Resources'))) page.node.set(name('Resources'), inherited)
  })
  for (const node of shared) node.delete(name('Resources'))
}

function unlink(doc: PDFDocument, dead: Map<PDFRef, PDFDict>): void {
  const { context, catalog } = doc

  const shown = new Set(doc.getPages().flatMap((page) => annotRefs(page.node)))
  const gone = new Set<PDFRef>(dead.keys())
  const keys = new Set<number>()
  const parentKey = (dict: PDFDict, key: string): void => {
    const value = dict.lookup(name(key))
    if (value instanceof PDFNumber) keys.add(value.asNumber())
  }
  for (const page of dead.values()) {
    parentKey(page, 'StructParents')
    for (const annot of annotRefs(page)) {
      if (shown.has(annot)) continue
      gone.add(annot)
      const dict = context.lookup(annot)
      if (dict instanceof PDFDict) parentKey(dict, 'StructParent')
    }
  }
  // Widgets the page did not list, but which say they are on it.
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(name('Subtype')) === name('Widget') && !shown.has(ref)) {
      const on = object.get(name('P'))
      if (on instanceof PDFRef && dead.has(on)) gone.add(ref)
    }
  }
  const pointsAway = (dest: PDFArray | undefined): boolean => {
    const to = dest && dest.size() ? dest.get(0) : undefined
    return to instanceof PDFRef && dead.has(to)
  }

  // Form fields whose every widget is gone, with their values.
  const form = catalog.lookup(name('AcroForm'))
  if (form instanceof PDFDict) {
    const visited = new Set<PDFObject>()
    const stays = (entry: PDFObject): boolean => {
      if (entry instanceof PDFRef && gone.has(entry)) return false
      const dict = context.lookup(entry)
      if (!(dict instanceof PDFDict) || visited.has(dict)) return true
      visited.add(dict)
      const kids = dict.lookup(name('Kids'))
      if (!(kids instanceof PDFArray) || !kids.size()) return true
      for (let i = kids.size() - 1; i >= 0; i--) if (!stays(kids.get(i))) kids.remove(i)
      if (kids.size()) return true
      if (entry instanceof PDFRef) gone.add(entry)
      return false
    }
    const fields = form.lookup(name('Fields'))
    if (fields instanceof PDFArray) {
      for (let i = fields.size() - 1; i >= 0; i--) if (!stays(fields.get(i))) fields.remove(i)
    }
    const order = form.lookup(name('CO'))
    if (order instanceof PDFArray) {
      for (let i = order.size() - 1; i >= 0; i--) if (gone.has(order.get(i) as PDFRef)) order.remove(i)
    }
    // A form of another kind holds every value again.
    form.delete(name('XFA'))
  }

  // Links on the pages that stay.
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(name('Annots'))
    if (!(annots instanceof PDFArray)) continue
    for (let i = annots.size() - 1; i >= 0; i--) {
      const dict = annots.lookup(i)
      if (!(dict instanceof PDFDict) || dict.get(name('Subtype')) !== name('Link')) continue
      if (!pointsAway(destinationOf(doc, dict))) continue
      const ref = annots.get(i)
      if (ref instanceof PDFRef) gone.add(ref)
      annots.remove(i)
    }
  }

  // Bookmarks: one that led to a removed page goes, and what was under it moves up.
  const outlines = catalog.lookup(name('Outlines'))
  if (outlines instanceof PDFDict) {
    type Item = { ref: PDFRef; dict: PDFDict; under: Item[] }
    const visited = new Set<PDFRef>()
    const read = (parent: PDFDict): Item[] => {
      const found: Item[] = []
      for (let ref = parent.get(name('First')); ref instanceof PDFRef && !visited.has(ref); ) {
        visited.add(ref)
        const dict = context.lookup(ref)
        if (!(dict instanceof PDFDict)) break
        const under = read(dict)
        if (pointsAway(destinationOf(doc, dict))) {
          gone.add(ref)
          found.push(...under)
        } else found.push({ ref, dict, under })
        ref = dict.get(name('Next'))
      }
      return found
    }
    // Returns how many rows show under this parent when it is open.
    const link = (parent: PDFDict, parentRef: PDFObject, items: Item[]): number => {
      for (const key of ['First', 'Last']) parent.delete(name(key))
      let rows = 0
      items.forEach((item, i) => {
        item.dict.set(name('Parent'), parentRef)
        for (const [key, other] of [['Prev', items[i - 1]], ['Next', items[i + 1]]] as const) {
          if (other) item.dict.set(name(key), other.ref)
          else item.dict.delete(name(key))
        }
        const count = item.dict.lookup(name('Count'))
        const closed = count instanceof PDFNumber && count.asNumber() < 0
        const inside = link(item.dict, item.ref, item.under)
        if (inside) item.dict.set(name('Count'), PDFNumber.of(closed ? -inside : inside))
        else item.dict.delete(name('Count'))
        rows += 1 + (closed ? 0 : inside)
      })
      if (items.length) {
        parent.set(name('First'), items[0].ref)
        parent.set(name('Last'), items.at(-1)!.ref)
      }
      return rows
    }
    const top = read(outlines)
    const rows = link(outlines, catalog.get(name('Outlines'))!, top)
    outlines.set(name('Count'), PDFNumber.of(rows))
    if (!top.length) catalog.delete(name('Outlines'))
  }

  // Named destinations and what opens first.
  const leadsAway = (value: PDFObject | undefined): boolean => {
    const found = value instanceof PDFDict ? value.lookup(name('D')) : value
    return found instanceof PDFArray && pointsAway(found)
  }
  const dests = catalog.lookup(name('Dests'))
  if (dests instanceof PDFDict) {
    for (const [key, value] of dests.entries()) if (leadsAway(context.lookup(value))) dests.delete(key)
  }
  const names = catalog.lookup(name('Names'))
  if (names instanceof PDFDict) {
    const visited = new Set<PDFObject>()
    const walk = (node: PDFObject | undefined): void => {
      if (!(node instanceof PDFDict) || visited.has(node)) return
      visited.add(node)
      const pairs = node.lookup(name('Names'))
      if (pairs instanceof PDFArray) {
        for (let i = pairs.size() - 2; i >= 0; i -= 2) {
          if (!leadsAway(pairs.lookup(i + 1))) continue
          pairs.remove(i + 1)
          pairs.remove(i)
        }
      }
      const kids = node.lookup(name('Kids'))
      if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i))
    }
    walk(names.lookup(name('Dests')))
  }
  if (leadsAway(catalog.lookup(name('OpenAction')))) catalog.delete(name('OpenAction'))

  // Article threads run from page to page; one cut page breaks them.
  if (catalog.has(name('Threads')) && doc.getPages().length) {
    catalog.delete(name('Threads'))
    for (const page of doc.getPages()) page.node.delete(name('B'))
  }

  scrubStructure(doc, dead, gone, keys)

  // Whatever else still names something removed.
  const seen = new Set<PDFObject>()
  const cut = (object: PDFObject | undefined): void => {
    if (object instanceof PDFStream) return cut(object.dict)
    if (!(object instanceof PDFDict || object instanceof PDFArray) || seen.has(object)) return
    seen.add(object)
    if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) {
        if (value instanceof PDFRef && gone.has(value)) object.delete(key)
        else cut(value)
      }
    } else {
      object.asArray().forEach((value, i) => {
        if (value instanceof PDFRef && gone.has(value)) object.set(i, PDFNull)
        else cut(value)
      })
    }
  }
  for (const [ref, object] of context.enumerateIndirectObjects()) if (!gone.has(ref)) cut(object)
}

// The structure tree repeats the words of the pages for screen readers.
function scrubStructure(doc: PDFDocument, dead: Map<PDFRef, PDFDict>, gone: Set<PDFRef>, keys: Set<number>): void {
  const { context } = doc
  const root = doc.catalog.lookup(name('StructTreeRoot'))
  if (!(root instanceof PDFDict)) return
  const visited = new Set<PDFObject>()
  const onDead = (page: PDFObject | undefined): boolean => page instanceof PDFRef && dead.has(page)
  // False if nothing of the element is left.
  const stays = (entry: PDFObject, inherited: PDFObject | undefined, above: PDFDict[]): boolean => {
    const value = context.lookup(entry)
    if (value instanceof PDFNumber) return !onDead(inherited)
    if (!(value instanceof PDFDict)) return true
    const type = value.get(name('Type'))
    const page = value.get(name('Pg')) ?? inherited
    if (type === name('MCR')) return !onDead(page)
    if (type === name('OBJR')) return !onDead(page) && !gone.has(value.get(name('Obj')) as PDFRef)
    if (visited.has(value)) return true
    visited.add(value)
    const held = value.get(name('K'))
    const list = context.lookup(held)
    const kids = list instanceof PDFArray ? list.asArray() : held ? [held] : []
    const kept = kids.filter((kid) => stays(kid, page, [...above, value]))
    if (kept.length !== kids.length) {
      value.set(name('K'), context.obj(kept))
      // Those above repeat its words too.
      for (const element of [...above, value]) for (const key of SPOKEN) element.delete(name(key))
    }
    const empty = kids.length ? !kept.length : onDead(value.get(name('Pg')))
    if (empty && entry instanceof PDFRef) gone.add(entry)
    return !empty
  }
  const top = root.get(name('K'))
  if (top) {
    const list = context.lookup(top)
    const kids = list instanceof PDFArray ? list.asArray() : [top]
    root.set(name('K'), context.obj(kids.filter((kid) => stays(kid, undefined, []))))
  }
  const numbers = new Set<PDFObject>()
  const clear = (node: PDFObject | undefined): void => {
    if (!(node instanceof PDFDict) || numbers.has(node)) return
    numbers.add(node)
    const pairs = node.lookup(name('Nums'))
    if (pairs instanceof PDFArray) {
      for (let i = pairs.size() - 2; i >= 0; i -= 2) {
        const key = pairs.lookup(i)
        if (!(key instanceof PDFNumber) || !keys.has(key.asNumber())) continue
        pairs.remove(i + 1)
        pairs.remove(i)
      }
    }
    const kids = node.lookup(name('Kids'))
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) clear(kids.lookup(i))
  }
  clear(root.lookup(name('ParentTree')))
}
