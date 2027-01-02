// What must not be left in, or lost from, a file that is saved.
import { describe, expect, it } from 'vitest'
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  StandardFonts,
  type PDFObject
} from '@cantoo/pdf-lib'
import { runEdit, runJob } from '../../src/renderer/src/edit/run'
import { copyPagesInto } from '../../src/renderer/src/edit/copy'
import { drawnFrom } from '../../src/renderer/src/features/protect/pdfpage'
import { analyse } from '../../src/renderer/src/edit/passwords'
import { compress, type Source } from '../../src/renderer/src/features/organize/core/compress'
import { jpegOrientation, withoutExif } from '../../src/renderer/src/features/organize/core/images'
import { loadPdfText } from './organize-text'

const name = PDFName.of

// Everything in a file that could be read back: every string and unpacked stream.
async function contents(bytes: Uint8Array, password?: string): Promise<string> {
  const doc = await PDFDocument.load(bytes, { password, updateMetadata: false })
  const found: string[] = []
  const visit = (o: PDFObject | undefined): void => {
    if (o instanceof PDFString || o instanceof PDFHexString) found.push(o.decodeText())
    else if (o instanceof PDFDict) for (const v of o.values()) visit(v)
    else if (o instanceof PDFArray) for (const v of o.asArray()) visit(v)
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) {
      visit(object)
      continue
    }
    visit(object.dict)
    let data: Uint8Array
    try {
      data = decodePDFRawStream(object).decode()
    } catch {
      continue
    }
    const text = Buffer.from(data).toString('latin1')
    // Text shown as hex strings is read too.
    found.push(text.replace(/<([0-9A-Fa-f]+)>/g, (_, hex) => Buffer.from(hex, 'hex').toString('latin1')))
  }
  return found.join('\n')
}

// Pages that all point at one another, as real documents do.
async function tangled(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const { context } = doc
  const pages = [1, 2, 3].map((n) => {
    const page = doc.addPage([300, 400])
    page.drawText(`SECRET${n}`, { x: 20, y: 360, size: 12, font })
    return page
  })
  const form = doc.getForm()
  pages.forEach((page, i) => {
    const field = form.createTextField(`field${i + 1}`)
    field.setText(`VALUE${i + 1}`)
    field.addToPage(page, { x: 20, y: 200, width: 100, height: 20, font })
  })
  // A link from every page to every other.
  pages.forEach((from, i) => {
    pages.forEach((to, j) => {
      if (i === j) return
      from.node.addAnnot(
        context.register(
          context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], Dest: [to.ref, 'Fit'] })
        )
      )
    })
  })
  // Article beads and a bookmark for each page.
  const beads = pages.map(() => context.nextRef())
  pages.forEach((page, i) => {
    context.assign(beads[i], context.obj({ P: page.ref, N: beads[(i + 1) % 3], V: beads[(i + 2) % 3], R: [0, 0, 1, 1] }))
    page.node.set(name('B'), context.obj([beads[i]]))
  })
  doc.catalog.set(name('Threads'), context.obj([context.register(context.obj({ F: beads[0] }))]))
  const outlines = context.nextRef()
  const items = pages.map(() => context.nextRef())
  pages.forEach((page, i) => {
    context.assign(
      items[i],
      context.obj({
        Title: PDFString.of(`Chapter SECRET${i + 1}`),
        Parent: outlines,
        Dest: [page.ref, 'Fit'],
        ...(i > 0 ? { Prev: items[i - 1] } : {}),
        ...(i < 2 ? { Next: items[i + 1] } : {})
      })
    )
  })
  context.assign(outlines, context.obj({ Type: 'Outlines', First: items[0], Last: items[2], Count: 3 }))
  doc.catalog.set(name('Outlines'), outlines)
  doc.catalog.set(name('OpenAction'), context.obj([pages[1].ref, 'Fit']))
  return doc.save({ updateFieldAppearances: false })
}

const linkTargets = async (bytes: Uint8Array): Promise<number[][]> => {
  const doc = await PDFDocument.load(bytes)
  const refs = doc.getPages().map((p) => p.ref)
  return doc.getPages().map((page) =>
    (page.node.Annots()?.asArray() ?? []).flatMap((ref) => {
      const annot = doc.context.lookup(ref, PDFDict)
      if (annot.get(name('Subtype')) !== name('Link')) return []
      const dest = annot.lookup(name('Dest'), PDFArray)
      return [refs.indexOf(dest.get(0) as PDFRef) + 1]
    })
  )
}

const fieldsOf = async (bytes: Uint8Array) => {
  const doc = await PDFDocument.load(bytes)
  return doc
    .getForm()
    .getFields()
    .map((f) => [f.getName(), (f as unknown as { getText(): string }).getText()])
}

describe('removed content is gone from the file', () => {
  it('deleted pages, with the links and bookmarks that pointed at them', async () => {
    const result = await runEdit(await tangled(), { type: 'organize.deletePages', pages: [2] })
    const all = await contents(result.bytes)
    expect(all).not.toContain('SECRET2')
    expect(all).not.toContain('VALUE2')
    expect(all).toContain('SECRET3')
    expect(await linkTargets(result.bytes)).toEqual([[2], [1]])
    const doc = await PDFDocument.load(result.bytes)
    expect(doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(name('Type')) === name('Page'))).toHaveLength(2)
    expect(await fieldsOf(result.bytes)).toEqual([
      ['field1', 'VALUE1'],
      ['field3', 'VALUE3']
    ])
    expect(await loadPdfText(result.bytes)).toEqual(['SECRET1', 'SECRET3'])
  })

  it('a deleted line of text', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([300, 400])
    page.drawText('HIDDENLINE', { x: 20, y: 300, size: 12, font })
    page.drawText('kept', { x: 20, y: 200, size: 12, font })
    const result = await runEdit(await doc.save(), {
      type: 'protect.replaceLine',
      page: 1,
      line: { x: 20, y: 300, width: 90, size: 12 },
      text: '',
      style: { family: 'sans', bold: false, italic: false }
    })
    const all = await contents(result.bytes)
    expect(all).not.toContain('HIDDENLINE')
    expect(all).toContain('kept')
  })
})

describe('parts of a file hold nothing of the other pages', () => {
  it('extracted pages, keeping links and fields among themselves', async () => {
    const [part] = (await runJob('organize.extract', { bytes: await tangled(), groups: [[1, 3]] })) as Uint8Array[]
    const all = await contents(part)
    expect(all).not.toContain('SECRET2')
    expect(all).not.toContain('VALUE2')
    expect(await linkTargets(part)).toEqual([[2], [1]])
    expect(await fieldsOf(part)).toEqual([
      ['field1', 'VALUE1'],
      ['field3', 'VALUE3']
    ])
  })

  it('split files', async () => {
    const parts = (await runJob('organize.split', { bytes: await tangled(), by: { every: 1 } })) as { bytes: Uint8Array }[]
    expect(parts).toHaveLength(3)
    for (const [i, { bytes }] of parts.entries()) {
      const all = await contents(bytes)
      for (const other of [1, 2, 3].filter((n) => n !== i + 1)) {
        expect(all).not.toContain(`SECRET${other}`)
        expect(all).not.toContain(`VALUE${other}`)
      }
      expect(all).toContain(`SECRET${i + 1}`)
    }
  })

  it('merged files keep their form fields, renaming those that clash', async () => {
    const bytes = await tangled()
    const merged = (await runJob('organize.merge', {
      inputs: [
        { name: 'a.pdf', bytes },
        { name: 'b.pdf', bytes }
      ]
    })) as { bytes: Uint8Array }
    const fields = await fieldsOf(merged.bytes)
    expect(fields.map(([n]) => n)).toEqual(['field1', 'field2', 'field3', 'field1_2', 'field2_2', 'field3_2'])
    expect((await linkTargets(merged.bytes))[3]).toEqual([5, 6])
  })

  it('duplicating a page keeps its links working', async () => {
    const result = await runEdit(await tangled(), { type: 'organize.duplicate', pages: [1] })
    expect((await linkTargets(result.bytes))[1]).toEqual([3, 4])
  })
})

describe('link addresses', () => {
  it('cannot break out of their string, and may be badly encoded', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const bytes = await doc.save()
    const add = async (url: string) => {
      const result = await runEdit(bytes, { type: 'protect.addLink', page: 1, rect: { x: 0, y: 0, w: 10, h: 10 }, url })
      const saved = await PDFDocument.load(result.bytes)
      const annot = saved.context.lookup(saved.getPage(0).node.Annots()!.get(0), PDFDict)
      const action = annot.lookup(name('A'), PDFDict)
      return { keys: action.keys().map(String).sort(), uri: (action.lookup(name('URI')) as PDFString).decodeText() }
    }
    expect(await add('https://a.example/)/S/JavaScript/JS(x\\')).toEqual({
      keys: ['/S', '/URI'],
      uri: 'https://a.example/%29/S/JavaScript/JS%28x%5C'
    })
    expect((await add('https://a.example/100%zz')).uri).toBe('https://a.example/100%25zz')
  })
})

describe('protection', () => {
  const protectedFile = async (userPassword: string, algorithm?: 'AES-128') => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.encrypt({ userPassword, ownerPassword: 'boss', permissions: { copying: false }, ...(algorithm && { algorithm }) })
    return doc.save()
  }
  const opens = async (bytes: Uint8Array, password: string) =>
    PDFDocument.load(bytes, { password }).then(
      () => true,
      () => false
    )
  const rotate = { type: 'core.rotatePages', pages: [1], by: 90 }

  it.each(['AES-128', undefined] as const)('knows which password opened a file (%s)', async (algorithm) => {
    const bytes = await protectedFile('open', algorithm)
    expect(await analyse(bytes, 'open')).toEqual({ user: 'open', owner: undefined })
    // With the older ciphers the owner password gives the other one back.
    expect(await analyse(bytes, 'boss')).toEqual({ user: algorithm ? 'open' : undefined, owner: 'boss' })
    const open = await protectedFile('', algorithm)
    expect(await analyse(open, '')).toEqual({ user: '', owner: undefined })
    expect(await analyse(open, 'boss')).toEqual({ user: '', owner: 'boss' })
  })

  it('keeps both passwords when both are known', async () => {
    const result = await runEdit(await protectedFile('open'), rotate, 'open', undefined, 'boss')
    expect(await opens(result.bytes, 'open')).toBe(true)
    expect(await analyse(result.bytes, 'open')).toEqual({ user: 'open', owner: undefined })
    expect(await analyse(result.bytes, 'boss')).toMatchObject({ owner: 'boss' })
    expect(result.owner).toBe('boss')
  })

  it('remembers the owner password the app itself set', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const source = await doc.save()
    const permissions = { printing: true, copying: false, modifying: true, annotating: true, fillingForms: true, documentAssembly: true }
    const result = await runEdit(source, { type: 'protect.setPassword', source, openPassword: 'open', ownerPassword: 'boss', permissions })
    expect([result.password, result.owner]).toEqual(['open', 'boss'])
  })
})

describe('compress', () => {
  // A JPEG that says it is to be turned a quarter.
  const exif = [
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0,
    0, 1, 0, 6, 0, 0, 0, 0, 0, 0
  ]
  const turned = new Uint8Array([0xff, 0xd8, ...exif, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])

  it('takes the orientation out of a JPEG before it is decoded', () => {
    expect(jpegOrientation(turned)).toBe(6)
    const plain = withoutExif(turned)
    expect([...plain]).toEqual([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])
  })

  it("tells the recoder the size the PDF says, and gives it a picture that isn't turned", async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([100, 100])
    const ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: 'XObject',
          Subtype: 'Image',
          Width: 40,
          Height: 20,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
          Filter: 'DCTDecode',
          Length: PDFNumber.of(turned.length)
        }),
        turned
      )
    )
    page.node.setXObject(name('Im0'), ref)
    const seen: Source[] = []
    await compress(await doc.save(), 'strong', async (source) => (seen.push(source), null))
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ kind: 'jpeg', width: 40, height: 20 })
    expect(jpegOrientation(seen[0].data)).toBe(1)
  })
})

// Pages that list nothing themselves: what they draw with is on the tree above.
async function inheriting(unreadable = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const { context } = doc
  const pages = [1, 2, 3].map(() => doc.addPage([300, 400]))
  const forms = pages.map((_, i) =>
    context.register(
      context.flateStream(`BT /F1 12 Tf 20 300 Td (FORMSECRET${i + 1}) Tj ET`, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 300, 400],
        Resources: { Font: { F1: font.ref } }
      })
    )
  )
  pages.forEach((page, i) => {
    const content =
      unreadable && i === 0
        ? context.stream('/Fm1 Do', { Filter: 'JBIG2Decode' })
        : context.flateStream(`/Fm${i + 1} Do`)
    page.node.set(name('Contents'), context.register(content))
    page.node.delete(name('Resources'))
  })
  doc.catalog.Pages().set(name('Resources'), context.obj({ XObject: { Fm1: forms[0], Fm2: forms[1], Fm3: forms[2] } }))
  return doc.save()
}

describe('lists shared from the page tree', () => {
  const nodes = async (bytes: Uint8Array) =>
    (await PDFDocument.load(bytes)).context
      .enumerateIndirectObjects()
      .flatMap(([, o]) => (o instanceof PDFDict && o.get(name('Type')) === name('Pages') ? [o] : []))

  it('do not keep what a deleted page drew', async () => {
    const result = await runEdit(await inheriting(), { type: 'organize.deletePages', pages: [2] })
    const all = await contents(result.bytes)
    expect(all).not.toContain('FORMSECRET2')
    expect(all).toContain('FORMSECRET1')
    expect(all).toContain('FORMSECRET3')
    for (const node of await nodes(result.bytes)) expect(node.has(name('Resources'))).toBe(false)
  })

  it('stop a page being deleted when another that shares them cannot be read', async () => {
    const gone = runEdit(await inheriting(true), { type: 'organize.deletePages', pages: [2] })
    await expect(gone).rejects.toThrow('cannot be deleted')
  })

  it('stop such a page being taken out without the others', async () => {
    const source = await PDFDocument.load(await inheriting(true))
    const out = await PDFDocument.create()
    await expect(copyPagesInto(out, source, [0])).rejects.toThrow('cannot be taken out')
    // With every page there is nothing of another to carry along.
    await expect(copyPagesInto(await PDFDocument.create(), source, [0, 1, 2])).resolves.toHaveLength(3)
  })

  it('are written on a page whose content cannot be read', async () => {
    const result = await runEdit(await inheriting(true), { type: 'organize.reorder', order: [1, 2, 3] })
    const doc = await PDFDocument.load(result.bytes)
    const listed = doc.getPage(0).node.Resources()!.lookup(name('XObject'), PDFDict)
    expect(listed.has(name('Fm1'))).toBe(true)
    for (const node of await nodes(result.bytes)) expect(node.has(name('Resources'))).toBe(false)
  })
})

describe('what a list can draw', () => {
  it('includes soft masks and the drawings of Type 3 letters', async () => {
    const doc = await PDFDocument.create()
    const { context } = doc
    const form = (words: string) =>
      context.register(context.flateStream(words, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
    const [mask, glyph, deeper] = [form('MASK'), form('GLYPH'), form('DEEPER')]
    const resources = context.obj({
      ExtGState: { G1: { SMask: { S: 'Luminosity', G: mask } }, G2: { SMask: 'None' } },
      Font: { T3: { Type: 'Font', Subtype: 'Type3', CharProcs: { a: glyph }, Resources: { XObject: { X: deeper } } } }
    })
    const found = drawnFrom(resources)
    for (const ref of [mask, glyph, deeper]) expect(found.has(context.lookup(ref)!)).toBe(true)
  })
})

// A tagged page, whose words are repeated for screen readers.
async function tagged(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const { context } = doc
  const page = doc.addPage([300, 400])
  const line = (y: number, words: string) => `BT /F1 12 Tf 20 ${y} Td (${words}) Tj ET`
  page.node.set(
    name('Contents'),
    context.register(
      context.flateStream(
        [
          `/Span <</MC#49D 0 /Actual#54ext (INLINEWORDS) /A#6Ct <${Buffer.from('HEXWORDS').toString('hex')}>>> BDC`,
          line(300, 'FIRSTLINE'),
          'EMC',
          '/Span /P0 BDC',
          line(250, 'SECONDLINE'),
          'EMC',
          '/P <</MCID 1 /ActualText (KEPTWORDS)>> BDC',
          line(200, 'kept'),
          'EMC'
        ].join('\n')
      )
    )
  )
  page.node.set(
    name('Resources'),
    context.obj({ Font: { F1: font.ref }, Properties: { P0: { MCID: 2, ActualText: PDFString.of('NAMEDWORDS') } } })
  )
  const root = context.nextRef()
  const section = context.nextRef()
  const element = (words: string, mcid: number) =>
    context.register(
      context.obj({ Type: 'StructElem', S: 'Span', P: section, Pg: page.ref, K: mcid, ActualText: PDFString.of(words), T: PDFString.of(`TITLE${words}`) })
    )
  context.assign(
    section,
    context.obj({
      Type: 'StructElem',
      S: 'Sect',
      P: root,
      Alt: PDFString.of('SECTIONWORDS'),
      K: [element('TREEONE', 0), element('TREEKEPT', 1), element('TREETWO', 2)]
    })
  )
  context.assign(root, context.obj({ Type: 'StructTreeRoot', K: section }))
  doc.catalog.set(name('StructTreeRoot'), root)
  return doc.save()
}

describe('words repeated for screen readers', () => {
  const op = (y: number, words: string) => ({
    type: 'protect.replaceLine',
    page: 1,
    line: { x: 20, y, width: 100, size: 12 },
    text: words,
    style: { family: 'sans' as const, bold: false, italic: false }
  })

  it('go with a deleted line', async () => {
    const first = await runEdit(await tagged(), op(300, ''))
    let all = await contents(first.bytes)
    for (const gone of ['FIRSTLINE', 'INLINEWORDS', 'HEXWORDS', 'TREEONE', 'SECTIONWORDS', 'TITLETREEONE']) expect(all).not.toContain(gone)
    for (const kept of ['KEPTWORDS', 'TREEKEPT', 'NAMEDWORDS', 'TREETWO']) expect(all).toContain(kept)
    all = await contents((await runEdit(first.bytes, op(250, ''))).bytes)
    for (const gone of ['SECONDLINE', 'NAMEDWORDS', 'TREETWO']) expect(all).not.toContain(gone)
    expect(all).toContain('KEPTWORDS')
  })

  it('go with a changed line', async () => {
    const all = await contents((await runEdit(await tagged(), op(300, 'New words'))).bytes)
    for (const gone of ['INLINEWORDS', 'HEXWORDS', 'TREEONE', 'SECTIONWORDS']) expect(all).not.toContain(gone)
    expect(all).toContain('TREEKEPT')
  })
})

// Pages with lists of their own, which may still name the same things.
async function separate(
  pageList: (forms: PDFRef[], context: PDFDocument['context']) => object[],
  contentOf: (i: number) => string,
  unreadable = -1
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const { context } = doc
  const forms = [1, 2, 3].map((n) =>
    context.register(
      context.flateStream(`BT /F1 12 Tf 20 300 Td (FORMSECRET${n}) Tj ET`, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 300, 400],
        Resources: { Font: { F1: font.ref } }
      })
    )
  )
  pageList(forms, context).forEach((XObject, i) => {
    const page = doc.addPage([300, 400])
    const content =
      i === unreadable ? context.stream(contentOf(i), { Filter: 'JBIG2Decode' }) : context.flateStream(contentOf(i))
    page.node.set(name('Contents'), context.register(content))
    page.node.set(name('Resources'), context.obj({ Font: { F1: font.ref }, XObject: XObject as Record<string, PDFRef> }))
  })
  return doc.save()
}

const deleteSecond = async (bytes: Uint8Array) => runEdit(await bytes, { type: 'organize.deletePages', pages: [2] })

describe('things two lists both name', () => {
  it('stop a deletion when a page that cannot be read names them', async () => {
    const bytes = await separate(([a, b]) => [{ Fm1: a, Fm2: b }, { Fm2: b }], (i) => `/Fm${i + 1} Do`, 0)
    await expect(deleteSecond(bytes)).rejects.toThrow('cannot be deleted')
    const source = await PDFDocument.load(bytes)
    await expect(copyPagesInto(await PDFDocument.create(), source, [0])).rejects.toThrow('cannot be taken out')
  })

  it('do not stop it when only the font is shared', async () => {
    const bytes = await separate(([a, b]) => [{ Fm1: a }, { Fm2: b }], (i) => `/Fm${i + 1} Do`, 0)
    const all = await contents((await deleteSecond(bytes)).bytes)
    expect(all).not.toContain('FORMSECRET2')
  })

  it('include what a form that cannot be read draws with', async () => {
    const wrapped = (forms: PDFRef[], context: PDFDocument['context']) => {
      const wrap = context.register(
        context.stream('/Fm2 Do', {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 300, 400],
          Resources: { XObject: { Fm2: forms[1] } },
          Filter: 'JBIG2Decode'
        })
      )
      return [{ Wrap: wrap }, { Fm2: forms[1] }]
    }
    const bytes = await separate(wrapped, (i) => (i ? '/Fm2 Do' : '/Wrap Do'))
    await expect(deleteSecond(bytes)).rejects.toThrow('cannot be deleted')
  })

  it('are matched however their names are written', async () => {
    // "A 1" and "B 2", and an ordinary name with one letter written as #xx.
    const bytes = await separate(
      ([a, b, c]) => {
        const all = { 'A#201': a, 'B#202': b, Fm3: c }
        return [all, all]
      },
      (i) => (i ? '/B#202 Do' : '/A#201 Do /Fm#33 Do')
    )
    const all = await contents((await deleteSecond(bytes)).bytes)
    expect(all).not.toContain('FORMSECRET2')
    expect(all).toContain('FORMSECRET1')
    expect(all).toContain('FORMSECRET3')
  })
})

describe('elements above a removed page', () => {
  it('no longer repeat its words', async () => {
    const doc = await PDFDocument.create()
    const { context } = doc
    const pages = [1, 2].map(() => doc.addPage([300, 400]))
    const [root, top, middle] = [context.nextRef(), context.nextRef(), context.nextRef()]
    const leaf = (i: number) =>
      context.register(context.obj({ Type: 'StructElem', S: 'Span', P: middle, Pg: pages[i].ref, K: 0 }))
    context.assign(
      middle,
      context.obj({ Type: 'StructElem', S: 'Div', P: top, K: [leaf(0), leaf(1)], Alt: PDFString.of('MIDDLEWORDS') })
    )
    context.assign(
      top,
      context.obj({ Type: 'StructElem', S: 'Sect', P: root, K: middle, ActualText: PDFString.of('TOPWORDS') })
    )
    context.assign(root, context.obj({ Type: 'StructTreeRoot', K: top }))
    doc.catalog.set(name('StructTreeRoot'), root)
    const all = await contents((await deleteSecond(await doc.save())).bytes)
    expect(all).not.toContain('MIDDLEWORDS')
    expect(all).not.toContain('TOPWORDS')
  })
})
