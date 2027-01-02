// Certificate signatures: signing with a .pfx or .p12, and checking. Worker side.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts
} from '@cantoo/pdf-lib'
import * as asn1js from 'asn1js'
import forge from 'node-forge'
import * as pkijs from 'pkijs'
import { openPdf, readSecurity } from '../../edit/pdf'
import { byteString, fromShown, name, pageBox, toBytes } from './pdfpage'

export type SignArgs = {
  bytes: Uint8Array
  certificate: Uint8Array
  passphrase: string
  reason?: string
  location?: string
  // The page that gets a visible stamp, from 1; none for an invisible signature.
  stampPage?: number
}

// Room for the signature and its certificates.
const ROOM = 16384
// Numbers wide enough to be written over in place.
const GAP = 9999999999

function readKeys(certificate: Uint8Array, passphrase: string) {
  let p12: forge.pkcs12.Pkcs12Pfx
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(byteString(certificate)), false, passphrase)
  } catch {
    throw new Error('The certificate could not be opened. Check the file and its password.')
  }
  const bags = (type: string) => p12.getBags({ bagType: type })[type] ?? []
  const key = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag), ...bags(forge.pki.oids.keyBag)][0]?.key as
    | forge.pki.rsa.PrivateKey
    | undefined
  const certificates = bags(forge.pki.oids.certBag).flatMap((bag) => (bag.cert ? [bag.cert] : []))
  if (!key?.n) throw new Error('This certificate has no RSA key that can sign.')
  const own = certificates.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n.equals(key.n))
  if (!own) throw new Error('The certificate does not match its key.')
  return { key, own, certificates }
}

const commonName = (cert: forge.pki.Certificate): string =>
  forge.util.decodeUtf8(String(cert.subject.getField('CN')?.value ?? 'Unnamed certificate'))

export async function sign(args: SignArgs): Promise<{ bytes: Uint8Array; signer: string }> {
  const { bytes, certificate, passphrase, reason, location, stampPage } = args
  if (await readSecurity(bytes)) throw new Error('Remove the password before signing.')
  const { key, own, certificates } = readKeys(certificate, passphrase)
  const now = new Date()
  if (now > own.validity.notAfter || now < own.validity.notBefore) {
    throw new Error('This certificate is not valid today.')
  }
  const signer = commonName(own)
  const doc = await openPdf(bytes)
  const { context } = doc
  const signature = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, GAP, GAP, GAP],
    Contents: PDFHexString.of('0'.repeat(ROOM * 2)),
    Name: PDFHexString.fromText(signer),
    M: PDFString.fromDate(now),
    ...(reason && { Reason: PDFHexString.fromText(reason) }),
    ...(location && { Location: PDFHexString.fromText(location) })
  })
  const page = doc.getPage(Math.min(Math.max(stampPage ?? 1, 1), doc.getPageCount()) - 1)
  let rect = [0, 0, 0, 0]
  let appearance: ReturnType<typeof context.register> | undefined
  if (stampPage) {
    const box = pageBox(page)
    const [w, h] = [220, 48]
    const a = fromShown(box, 36, 36)
    const b = fromShown(box, 36 + w, 36 + h)
    rect = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const plain = (s: string): string => s.replace(/[^\x20-\x7e\xa0-\xff]/g, '?').slice(0, 40)
    const draw = (text: string, y: number, size: number): string =>
      `BT /F0 ${size} Tf 0 g 6 ${y} Td ${font.encodeText(plain(text))} Tj ET`
    const content = [
      `1 g 0 0 ${w} ${h} re f 0 G 0.5 w 0 0 ${w} ${h} re S`,
      draw('Digitally signed by', 35, 8),
      draw(signer, 20, 11),
      draw(now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC', 7, 8)
    ].join('\n')
    // Turned with the page, so the stamp reads upright.
    const matrices: Record<number, number[]> = { 90: [0, 1, -1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, -1, 1, 0, 0, 0] }
    appearance = context.register(
      context.stream(toBytes(content), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, w, h],
        Resources: { Font: { F0: font.ref } },
        ...(matrices[box.rotation] && { Matrix: matrices[box.rotation] })
      })
    )
  }
  const catalog = doc.catalog
  let form = catalog.lookup(name('AcroForm'))
  if (!(form instanceof PDFDict)) {
    form = context.obj({ Fields: [] })
    catalog.set(name('AcroForm'), form)
  }
  const acro = form as PDFDict
  let fields = acro.lookup(name('Fields'))
  if (!(fields instanceof PDFArray)) {
    fields = context.obj([])
    acro.set(name('Fields'), fields)
  }
  const widget = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      Rect: rect,
      V: context.register(signature),
      T: PDFString.of(`Signature ${now.getTime()}`),
      F: 132,
      P: page.ref,
      ...(appearance && { AP: { N: appearance } })
    })
  )
  ;(fields as PDFArray).push(widget)
  acro.set(name('SigFlags'), PDFNumber.of(3))
  page.node.addAnnot(widget)

  const draft = byteString(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
  const hole = draft.lastIndexOf('<' + '0'.repeat(ROOM * 2) + '>')
  const range = draft.lastIndexOf(`[ 0 ${GAP} ${GAP} ${GAP} ]`)
  if (hole < 0 || range < 0) throw new Error('The signature could not be placed in this file.')
  const after = hole + ROOM * 2 + 2
  const written = `[ 0 ${hole} ${after} ${draft.length - after} ]`
  const ranged = draft.slice(0, range) + written.padEnd(`[ 0 ${GAP} ${GAP} ${GAP} ]`.length) + draft.slice(range + `[ 0 ${GAP} ${GAP} ${GAP} ]`.length)

  const p7 = forge.pkcs7.createSignedData()
  p7.content = forge.util.createBuffer(ranged.slice(0, hole) + ranged.slice(after))
  certificates.forEach((c) => p7.addCertificate(c))
  p7.addSigner({
    key,
    certificate: own,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // forge takes a Date here, whatever its types say.
      { type: forge.pki.oids.signingTime, value: now as unknown as string }
    ]
  })
  p7.sign({ detached: true })
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes()
  if (der.length > ROOM) throw new Error('This certificate chain is too long to fit.')
  const hex = forge.util.bytesToHex(der).padEnd(ROOM * 2, '0')
  return { bytes: toBytes(ranged.slice(0, hole) + `<${hex}>` + ranged.slice(after)), signer }
}

export type SignatureReport = {
  signer: string
  issuer: string
  signedAt?: string
  // The signed bytes are as they were signed.
  intact: boolean
  // Nothing was added to the file after signing.
  coversAll: boolean
  selfSigned: boolean
  expired: boolean
  problem?: string
}

const rdn = (value: pkijs.RelativeDistinguishedNames): string => {
  const common = value.typesAndValues.find((t) => t.type === '2.5.4.3') ?? value.typesAndValues[0]
  return common ? String(common.value.valueBlock.value) : 'Unknown'
}

// A signature counts only if the two signed ranges are everything but the
// signature itself. Otherwise something unsigned can be hidden between them.
async function check(text: string, bytes: Uint8Array, range: number[], contents: Uint8Array): Promise<SignatureReport> {
  const report: SignatureReport = {
    signer: 'Unknown',
    issuer: 'Unknown',
    intact: false,
    coversAll: false,
    selfSigned: false,
    expired: false
  }
  try {
    const [a, b, c, d] = range
    const gap = text.slice(b, c)
    if (
      !range.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      a !== 0 ||
      b <= 0 ||
      c <= b ||
      c + d > bytes.length ||
      // Signed bytes that are not the start of a PDF are something else reused.
      !text.startsWith('%PDF-') ||
      b < 5 ||
      !/^<[0-9A-Fa-f\s]*>$/.test(gap)
    ) {
      throw new Error('The signed ranges are not laid out as a signature’s should be.')
    }
    const der = toBytes(forge.util.hexToBytes(gap.slice(1, -1).replace(/\s/g, '')))
    if (der.length !== contents.length || der.some((byte, i) => byte !== contents[i])) {
      throw new Error('The signature in the file is not the one the document names.')
    }
    const parsed = asn1js.fromBER(der.buffer as ArrayBuffer)
    const content = new pkijs.ContentInfo({ schema: parsed.result })
    if (content.contentType !== '1.2.840.113549.1.7.2') throw new Error('This is not a signature.')
    const signed = new pkijs.SignedData({ schema: content.content })
    // Content inside the signature would be verified in place of the file.
    if (signed.encapContentInfo.eContent !== undefined) {
      throw new Error('The signature carries its own content instead of signing this file.')
    }
    if (signed.encapContentInfo.eContentType !== '1.2.840.113549.1.7.1') {
      throw new Error('The signature is not a signature of file data.')
    }
    const data = new Uint8Array(b + d)
    data.set(bytes.subarray(0, b))
    data.set(bytes.subarray(c, c + d), b)
    if (signed.signerInfos.length !== 1) throw new Error('A signature should have exactly one signer.')
    const info = signed.signerInfos[0]
    const sid = info.sid
    if (!(sid instanceof pkijs.IssuerAndSerialNumber)) throw new Error('This kind of signer reference is not supported.')
    const own = (signed.certificates ?? []).find(
      (x): x is pkijs.Certificate =>
        x instanceof pkijs.Certificate && x.issuer.isEqual(sid.issuer) && x.serialNumber.isEqual(sid.serialNumber)
    )
    if (!own) throw new Error('The signer’s certificate is not in the signature.')
    report.signer = rdn(own.subject)
    report.issuer = rdn(own.issuer)
    report.selfSigned = own.issuer.isEqual(own.subject)
    const time = info.signedAttrs?.attributes.find((x) => x.type === '1.2.840.113549.1.9.5')
    const signedAt: Date | undefined = time && new pkijs.Time({ schema: time.values[0] }).value
    report.signedAt = signedAt?.toISOString()
    const at = signedAt ?? new Date()
    report.expired = at > own.notAfter.value || at < own.notBefore.value
    // Only the certificate that is shown may be the one that verifies.
    signed.certificates = [own]
    const result = await signed.verify({ signer: 0, data: data.buffer, checkChain: false, extendedMode: true })
    report.intact = result.signatureVerified === true
    report.coversAll = report.intact && c + d === bytes.length
  } catch (error) {
    report.problem = error instanceof Error ? error.message : 'The signature could not be read.'
  }
  return report
}

export async function checkSignatures(args: { bytes: Uint8Array; password?: string }): Promise<SignatureReport[]> {
  const { bytes, password } = args
  const doc: PDFDocument = await openPdf(bytes, password)
  // A signature's own bytes are never encrypted, so a protected file is also read
  // as it stands, to get them unchanged.
  const stored = (await readSecurity(bytes))
    ? await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
    : doc
  const found: { range: number[]; contents: Uint8Array }[] = []
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || !object.has(name('Contents')) || !object.has(name('ByteRange'))) continue
    if (object.lookup(name('Type')) === PDFName.of('DocTimeStamp')) continue
    const range = object.lookup(name('ByteRange'))
    if (!(range instanceof PDFArray) || range.size() !== 4) continue
    const raw = stored.context.lookup(ref)
    const value = (raw instanceof PDFDict ? raw : object).lookup(name('Contents'))
    found.push({
      range: range.asArray().map((n) => (n instanceof PDFNumber ? n.asNumber() : -1)),
      contents: value instanceof PDFHexString || value instanceof PDFString ? value.asBytes() : new Uint8Array()
    })
  }
  const text = byteString(bytes)
  return Promise.all(found.map(({ range, contents }) => check(text, bytes, range, contents)))
}
