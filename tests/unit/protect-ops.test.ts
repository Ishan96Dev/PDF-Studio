import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib'
import * as asn1js from 'asn1js'
import forge from 'node-forge'
import * as pkijs from 'pkijs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { runEdit, runJob } from '../../src/renderer/src/edit/run'
import { findLeft } from '../../src/renderer/src/features/protect/redact'
import { occurrences, pageText, rangeRects, textLines, textUnder, type TextItem } from '../../src/renderer/src/features/protect/pagetext'
import type { SignatureReport } from '../../src/renderer/src/features/protect/sign'

const SECRET = 'rowan.vale@example.com'

// A 1x1 white PNG.
const PNG = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', 'base64')
)

async function items(bytes: Uint8Array, page = 1, password?: string): Promise<TextItem[]> {
  const doc = await getDocument({ data: bytes.slice(), password }).promise
  const content = await (await doc.getPage(page)).getTextContent()
  const list = content.items as TextItem[]
  await doc.loadingTask.destroy()
  return list
}

async function extract(bytes: Uint8Array, password?: string): Promise<string> {
  const doc = await getDocument({ data: bytes.slice(), password }).promise
  let text = ''
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent()
    text += content.items.map((i) => ('str' in i ? i.str : '')).join(' ') + '\n'
  }
  await doc.loadingTask.destroy()
  return text
}

// Two pages sharing one font, with the secret all over the first: text, a note,
// a form value, a bookmark, the metadata and a link from page two back to it.
async function secretive(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`Lease of ${SECRET}`)
  doc.setSubject(SECRET)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const one = doc.addPage([400, 400])
  one.drawText(`Email: ${SECRET}`, { x: 40, y: 340, size: 12, font })
  const two = doc.addPage([400, 400])
  two.drawText('Nothing private here', { x: 40, y: 340, size: 12, font })
  const field = doc.getForm().createTextField('mail')
  field.setText(SECRET)
  field.addToPage(one, { x: 40, y: 200, width: 200, height: 20 })
  const { context } = doc
  two.node.addAnnot(
    context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], Dest: [one.ref, 'Fit'] }))
  )
  const root = context.nextRef()
  const mark = context.register(context.obj({ Title: PDFString.of(SECRET), Parent: root, Dest: [one.ref, 'Fit'] }))
  context.assign(root, context.obj({ Type: 'Outlines', First: mark, Last: mark, Count: 1 }))
  doc.catalog.set(PDFName.of('Outlines'), root)
  await doc.attach(Buffer.from(SECRET), 'note.txt')
  return doc.save()
}

const rebuilt = [{ page: 1, width: 400, height: 400, image: PNG, words: [{ text: 'Email:', x: 40, y: 340, w: 36, h: 12 }] }]

describe('text on a page', () => {
  it('finds what lies under a box and boxes what is found', async () => {
    const text = pageText(await items(await secretive()))
    const [hit] = occurrences(text.text, SECRET)
    const rects = rangeRects(text, hit.start, hit.end)
    expect(rects).toHaveLength(1)
    expect(textUnder(text, rects).join('')).toContain('rowan.vale@example.co')
    expect(occurrences('asleep Lee', 'Lee')).toHaveLength(1)
    expect(occurrences('r o w an@x', 'rowan@x')).toHaveLength(1)
  })
})

describe('redaction', () => {
  it('leaves no way to read the string out of the new file', async () => {
    const bytes = await secretive()
    const result = (await runJob('protect.redact', { bytes, pages: rebuilt, strings: [SECRET] })) as { bytes: Uint8Array }
    expect(await extract(result.bytes)).not.toContain('rowan')
    expect(await findLeft(result.bytes, [SECRET])).toEqual([])
    const raw = Buffer.from(result.bytes).toString('latin1')
    expect(raw).not.toContain(SECRET)
    expect(raw).not.toContain(Buffer.from(SECRET).toString('hex').toUpperCase())
    const doc = await PDFDocument.load(result.bytes)
    expect(doc.getPageCount()).toBe(2)
    expect(doc.getTitle()).toBeUndefined()
    for (const key of ['Outlines', 'AcroForm', 'Names', 'Metadata']) expect(doc.catalog.has(PDFName.of(key))).toBe(false)
    expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0)
    expect(doc.getPage(1).node.Annots()?.size() ?? 0).toBe(0)
    expect(await extract(result.bytes)).toContain('Nothing private here')
    expect(await extract(result.bytes)).toContain('Email:')
  })

  it('refuses to save if a redacted string is still there', async () => {
    const bytes = await secretive()
    await expect(runJob('protect.redact', { bytes, pages: rebuilt, strings: ['Nothing private'] })).rejects.toThrow('Not saved')
  })

  it('keeps what a form draws by names of the page, and drops what no page draws', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([400, 400])
    const { context } = doc
    const picture = await doc.embedPng(PNG)
    await picture.embed()
    const form = context.register(context.stream('q 10 0 0 10 0 0 cm /Inner Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
    const unused = context.register(context.stream('BT (rowan) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
    page.node.normalizedEntries().Resources.set(PDFName.of('XObject'), context.obj({ Outer: form, Inner: picture.ref, Other: unused }))
    page.node.addContentStream(context.register(context.stream('/Outer Do')))
    doc.addPage([400, 400])
    const result = (await runJob('protect.redact', {
      bytes: await doc.save(),
      pages: [{ page: 2, width: 400, height: 400, image: PNG, words: [] }],
      strings: []
    })) as { bytes: Uint8Array }
    const out = await PDFDocument.load(result.bytes)
    const kept = String(out.getPage(0).node.Resources()!.lookup(PDFName.of('XObject')))
    expect(kept).toContain('/Inner')
    expect(kept).toContain('/Outer')
    expect(kept).not.toContain('/Other')
  })

  it('keeps the file protected', async () => {
    const doc = await PDFDocument.load(await secretive())
    doc.encrypt({ userPassword: 'pw', ownerPassword: 'own' })
    const bytes = await doc.save()
    const result = (await runJob('protect.redact', { bytes, password: 'pw', pages: rebuilt, strings: [SECRET] })) as {
      bytes: Uint8Array
      password?: string
    }
    expect(result.password).toBe('pw')
    await expect(PDFDocument.load(result.bytes)).rejects.toThrow()
    expect(await extract(result.bytes, 'pw')).not.toContain('rowan')
  })
})

const allowed = { printing: true, copying: true, modifying: true, annotating: true, fillingForms: true, documentAssembly: true }

describe('passwords and metadata', () => {
  it('sets a password and removes it again only with the right one', async () => {
    const bytes = await secretive()
    const locked = await runEdit(bytes, {
      type: 'protect.setPassword',
      source: bytes,
      openPassword: 'open-me',
      ownerPassword: '',
      permissions: { ...allowed, copying: false }
    })
    expect(locked.password).toBe('open-me')
    await expect(PDFDocument.load(locked.bytes)).rejects.toThrow()
    await expect(
      runEdit(locked.bytes, { type: 'protect.unlock', source: locked.bytes, password: 'nope' }, 'open-me')
    ).rejects.toThrow('not the password')
    const open = await runEdit(locked.bytes, { type: 'protect.unlock', source: locked.bytes, password: 'open-me' }, 'open-me')
    expect(open.password).toBeUndefined()
    expect(Buffer.from(open.bytes).toString('latin1')).not.toContain('/Encrypt')
    expect(await extract(open.bytes)).toContain(SECRET)
  })

  it('needs the owner password to lift restrictions from a file that opens freely', async () => {
    const bytes = await secretive()
    const limited = await runEdit(bytes, {
      type: 'protect.setPassword',
      source: bytes,
      openPassword: '',
      ownerPassword: 'boss',
      permissions: { ...allowed, printing: false }
    })
    const unlock = (password: string) => runEdit(limited.bytes, { type: 'protect.unlock', source: limited.bytes, password })
    await expect(unlock('guess')).rejects.toThrow('not the password')
    expect(Buffer.from((await unlock('boss')).bytes).toString('latin1')).not.toContain('/Encrypt')
  })

  it('removes metadata from the file itself', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.setTitle('Secret title')
    doc.setAuthor('Someone Private')
    const xmp = doc.context.stream('<x:xmpmeta>Someone Private</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmp))
    const result = await runEdit(await doc.save({ useObjectStreams: false }), { type: 'protect.removeMetadata' })
    const after = await PDFDocument.load(result.bytes, { updateMetadata: false })
    expect([after.getTitle(), after.getAuthor()]).toEqual([undefined, undefined])
    expect(Buffer.from(result.bytes).toString('latin1')).not.toContain('Someone Private')
  })
})

function certificate(passphrase: string): Uint8Array {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86400000)
  cert.validity.notAfter = new Date(Date.now() + 86400000)
  const subject = [{ name: 'commonName', value: 'Test Signer' }]
  cert.setSubject(subject)
  cert.setIssuer(subject)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], passphrase, { algorithm: '3des' })
  return Uint8Array.from(forge.asn1.toDer(p12).getBytes(), (c) => c.charCodeAt(0))
}

describe('certificate signatures', () => {
  it('signs, checks, and notices a change', async () => {
    const bytes = await secretive()
    const p12 = certificate('pass')
    await expect(runJob('protect.sign', { bytes, certificate: p12, passphrase: 'no' })).rejects.toThrow('could not be opened')
    const signed = (await runJob('protect.sign', { bytes, certificate: p12, passphrase: 'pass', stampPage: 1 })) as {
      bytes: Uint8Array
    }
    const check = async (data: Uint8Array) => (await runJob('protect.signatures', { bytes: data })) as SignatureReport[]
    expect(await check(bytes)).toEqual([])
    const [good] = await check(signed.bytes)
    expect(good).toMatchObject({ signer: 'Test Signer', intact: true, coversAll: true, selfSigned: true, expired: false })
    const changed = signed.bytes.slice()
    const at = Buffer.from(changed).indexOf('rowan.vale@', 0, 'latin1')
    const target = at >= 0 ? at : 12
    changed[target] ^= 1
    expect((await check(changed))[0].intact).toBe(false)
    const longer = new Uint8Array([...signed.bytes, 10])
    expect((await check(longer))[0].coversAll).toBe(false)
  }, 30000)
})

describe('editing', () => {
  const style = { family: 'sans', bold: false, italic: false }
  const page = async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const sheet = doc.addPage([400, 400])
    sheet.drawText('Rent is 900 a month.', { x: 40, y: 340, size: 12, font })
    sheet.drawText('The deposit is held.', { x: 40, y: 320, size: 12, font })
    sheet.drawImage(await doc.embedPng(PNG), { x: 100, y: 100, width: 50, height: 40 })
    return doc.save()
  }

  it('changes and deletes one line and leaves the others', async () => {
    const bytes = await page()
    const [line] = textLines(await items(bytes))
    expect(line.text).toBe('Rent is 900 a month.')
    const changed = await runEdit(bytes, { type: 'protect.replaceLine', page: 1, line, text: 'Rent is 950.', style })
    const text = await extract(changed.bytes)
    expect(text).toContain('Rent is 950.')
    expect(text).toContain('The deposit is held.')
    expect(text).not.toContain('900')
    const gone = await runEdit(bytes, { type: 'protect.replaceLine', page: 1, line, text: '', style })
    expect(await extract(gone.bytes)).not.toContain('Rent')
  })

  it('moves, replaces and deletes a picture', async () => {
    const bytes = await page()
    const list = async (data: Uint8Array) => (await runJob('protect.images', { bytes: data, page: 1 })) as { x: number; w: number }[]
    expect(await list(bytes)).toMatchObject([{ x: 100, y: 100, w: 50, h: 40 }])
    const rect = { x: 10, y: 20, w: 100, h: 80 }
    const moved = await runEdit(bytes, { type: 'protect.changeImage', page: 1, index: 0, action: 'move', rect })
    expect(await list(moved.bytes)).toMatchObject([rect])
    const swapped = await runEdit(bytes, { type: 'protect.changeImage', page: 1, index: 0, action: 'replace', image: PNG })
    expect(await list(swapped.bytes)).toMatchObject([{ x: 100, w: 50 }])
    const removed = await runEdit(bytes, { type: 'protect.changeImage', page: 1, index: 0, action: 'delete' })
    expect(await list(removed.bytes)).toEqual([])
  })

  it('adds text, pictures, links, headers and watermarks', async () => {
    let bytes: Uint8Array = await page()
    const apply = async (op: { type: string; [key: string]: unknown }) => void (bytes = (await runEdit(bytes, op)).bytes)
    await apply({ type: 'protect.addText', page: 1, x: 40, y: 200, text: 'Added words', style: { ...style, size: 14, color: '#000000' } })
    await apply({ type: 'protect.addImage', page: 1, rect: { x: 200, y: 200, w: 20, h: 20 }, image: PNG })
    await apply({ type: 'protect.addLink', page: 1, rect: { x: 40, y: 200, w: 80, h: 14 }, url: 'https://example.com/terms' })
    await expect(
      runEdit(bytes, { type: 'protect.addLink', page: 1, rect: { x: 0, y: 0, w: 1, h: 1 }, url: 'file:///c:/x' })
    ).rejects.toThrow('address')
    await apply({
      type: 'protect.stamp',
      header: ['Confidential', '', ''],
      footer: ['', 'Page {page} of {pages}', ''],
      watermark: { text: 'DRAFT', opacity: 0.2, angle: 45, size: 60 },
      size: 10,
      color: '#333333',
      pages: []
    })
    const text = await extract(bytes)
    for (const part of ['Added words', 'Confidential', 'Page 1 of 1', 'DRAFT']) expect(text).toContain(part)
    const links = await runJob('protect.links', { bytes, page: 1 })
    expect(links).toMatchObject([{ target: 'https://example.com/terms' }])
    await apply({ type: 'protect.removeLink', page: 1, index: 0 })
    expect(await runJob('protect.links', { bytes, page: 1 })).toEqual([])
  })
})

describe('forged signatures', () => {
  const check = async (data: Uint8Array) => (await runJob('protect.signatures', { bytes: data })) as SignatureReport[]

  // A signed file, its parts, and the signature's object as text.
  async function signed() {
    const result = (await runJob('protect.sign', { bytes: await secretive(), certificate: certificate('p'), passphrase: 'p' })) as {
      bytes: Uint8Array
    }
    const text = Buffer.from(result.bytes).toString('latin1')
    const range = /\/ByteRange \[ 0 (\d+) (\d+) (\d+) *\]/.exec(text)!
    const [b, c, d] = range.slice(1).map(Number)
    const object = [...text.slice(0, range.index).matchAll(/(\d+) 0 obj/g)].pop()!
    const dictionary = text.slice(object.index, text.indexOf('endobj', range.index) + 6)
    return { text, b, c, d, dictionary, range: range[0] }
  }
  const bytesOf = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'))

  it('rejects content wrapped between the signed ranges', async () => {
    const { text, b, c, d, dictionary, range } = await signed()
    const evil = '\n99 0 obj\n<< /Evil true >>\nendobj\n'
    const moved = dictionary.replace(range, `/ByteRange [ 0 ${b} ${c + evil.length} ${d} ]`)
    const forged = text.slice(0, c) + evil + text.slice(c) + '\n' + moved + '\n'
    const [report] = await check(bytesOf(forged))
    expect(report).toMatchObject({ intact: false, coversAll: false })
    expect(report.problem).toContain('not laid out')
  }, 30000)

  it('rejects a signature that carries the original content with it', async () => {
    const { text, b, c, d, range } = await signed()
    const original = bytesOf(text.slice(0, b) + text.slice(c, c + d))
    const der = bytesOf(forge.util.hexToBytes(text.slice(b + 1, c - 1)))
    const parsed = new pkijs.ContentInfo({ schema: asn1js.fromBER(der.buffer as ArrayBuffer).result })
    const cms = new pkijs.SignedData({ schema: parsed.content })
    cms.encapContentInfo.eContent = new asn1js.OctetString({ valueHex: original.slice().buffer as ArrayBuffer })
    const carried = new pkijs.ContentInfo({ contentType: parsed.contentType, content: cms.toSchema(true) })
    const hex = `<${Buffer.from(carried.toSchema().toBER()).toString('hex')}>`
    // The page says something else, and the ranges are written to fit the new signature.
    const tail = text.slice(c, c + d)
    const head = text.slice(0, b).replace(range, `/ByteRange [ 0 ${b} ${b + hex.length} ${tail.length} ]`.padEnd(range.length))
    const forged = head.slice(0, 10) + 'XXXX' + head.slice(14) + hex + tail
    const [report] = await check(bytesOf(forged))
    expect(report).toMatchObject({ intact: false, coversAll: false })
    expect(report.problem).toBe('The signature carries its own content instead of signing this file.')
  }, 30000)

  it('rejects another content type, and a second signer', async () => {
    const { text, b, c } = await signed()
    const der = bytesOf(forge.util.hexToBytes(text.slice(b + 1, c - 1)))
    const altered = async (change: (cms: pkijs.SignedData) => void) => {
      const parsed = new pkijs.ContentInfo({ schema: asn1js.fromBER(der.slice().buffer as ArrayBuffer).result })
      const cms = new pkijs.SignedData({ schema: parsed.content })
      change(cms)
      const out = new pkijs.ContentInfo({ contentType: parsed.contentType, content: cms.toSchema(true) })
      // Both the gap and /Contents are the same string, so one replacement changes both.
      const hex = Buffer.from(out.toSchema().toBER()).toString('hex').padEnd(c - b - 2, '0')
      expect(hex).toHaveLength(c - b - 2)
      return (await check(bytesOf(text.slice(0, b) + `<${hex}>` + text.slice(c))))[0]
    }
    expect(await altered(() => {})).toMatchObject({ intact: true })
    expect(await altered((cms) => (cms.encapContentInfo.eContentType = '1.2.840.113549.1.9.16.1.4'))).toMatchObject({ intact: false })
    expect(await altered((cms) => cms.signerInfos.push(cms.signerInfos[0]))).toMatchObject({ intact: false })
  }, 30000)

  it('rejects a signature that is not the one in the gap', async () => {
    const { text, dictionary } = await signed()
    const other = dictionary.replace(/\/Contents <../, '/Contents <31')
    const [report] = await check(bytesOf(`${text}\n${other}\n`))
    expect(report).toMatchObject({ intact: false, coversAll: false })
  }, 30000)

  it('rejects ranges that cannot be right', async () => {
    const { text, b, c, d, dictionary, range } = await signed()
    for (const bad of [`[ 1 ${b} ${c} ${d} ]`, `[ 0 ${b} ${b} ${d} ]`, `[ 0 0 ${c} ${d} ]`, `[ 0 ${b} ${c} 999999999 ]`, `[ 0 ${b} -1 ${d} ]`]) {
      const forged = `${text}\n${dictionary.replace(range, `/ByteRange ${bad}`)}\n`
      expect((await check(bytesOf(forged)))[0]).toMatchObject({ intact: false, coversAll: false })
    }
  }, 30000)
})
