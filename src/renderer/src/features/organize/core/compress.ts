// Making a file smaller: unused objects go, plain streams are packed, and large
// pictures are made smaller and saved as JPEG.
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  type PDFDocument,
  type PDFObject
} from '@cantoo/pdf-lib'
import { openPdf, readSecurity, savePdf } from '../../../edit/pdf'
import { withoutExif } from './images'
import { prune } from './pages'

export type Level = 'light' | 'balanced' | 'strong'
export type Compressed = { bytes: Uint8Array; before: number; after: number }

export type Source =
  | { kind: 'jpeg'; data: Uint8Array; width: number; height: number }
  | { kind: 'raw'; data: Uint8Array; channels: 1 | 3; width: number; height: number }
export type Target = { width: number; height: number; quality: number }
// Draws the picture at the size asked for and gives it back as a JPEG, or null.
export type Recode = (source: Source, target: Target) => Promise<Uint8Array | null>

const SETTINGS = { balanced: { dpi: 150, quality: 0.72 }, strong: { dpi: 96, quality: 0.55 } }

const name = PDFName.of

// The longest side, in points, of the pages that show each picture.
function reach(doc: PDFDocument): Map<PDFRef, number> {
  const sides = new Map<PDFRef, number>()
  const walk = (resources: PDFObject | undefined, side: number, seen: Set<PDFRef>): void => {
    if (!(resources instanceof PDFDict)) return
    const objects = resources.lookup(name('XObject'))
    if (!(objects instanceof PDFDict)) return
    for (const ref of objects.values()) {
      if (!(ref instanceof PDFRef) || seen.has(ref)) continue
      seen.add(ref)
      const object = doc.context.lookup(ref)
      if (!(object instanceof PDFRawStream)) continue
      if (object.dict.get(name('Subtype')) === name('Form')) walk(object.dict.lookup(name('Resources')), side, seen)
      else sides.set(ref, Math.max(side, sides.get(ref) ?? 0))
    }
  }
  for (const page of doc.getPages()) {
    const { width, height } = page.getMediaBox()
    walk(page.node.Resources(), Math.max(width, height), new Set())
  }
  return sides
}

// The picture as something that can be redrawn, or null to leave it alone.
function readImage(stream: PDFRawStream): Source | null {
  const { dict } = stream
  if (dict.get(name('Subtype')) !== name('Image')) return null
  // Stencils and colour keys do not survive JPEG.
  if (dict.has(name('ImageMask')) || dict.has(name('Mask')) || dict.has(name('Decode'))) return null
  const softMask = dict.lookup(name('SMask'))
  if (softMask instanceof PDFRawStream && softMask.dict.has(name('Matte'))) return null
  const width = dict.lookup(name('Width'))
  const height = dict.lookup(name('Height'))
  const bits = dict.lookup(name('BitsPerComponent'))
  if (!(width instanceof PDFNumber && height instanceof PDFNumber)) return null
  let space = dict.lookup(name('ColorSpace'))
  let channels = 0
  if (space === name('DeviceRGB')) channels = 3
  else if (space === name('DeviceGray')) channels = 1
  else if (space instanceof PDFArray && space.lookup(0) === name('ICCBased')) {
    const profile = space.lookup(1)
    const n = profile instanceof PDFRawStream ? profile.dict.lookup(name('N')) : undefined
    channels = n instanceof PDFNumber ? n.asNumber() : 0
  }
  if (channels !== 1 && channels !== 3) return null
  let filter = dict.lookup(name('Filter'))
  if (filter instanceof PDFArray && filter.size() === 1) filter = filter.lookup(0)
  // A PDF shows a JPEG as its samples are, whatever a camera noted in it.
  if (filter === name('DCTDecode')) {
    return { kind: 'jpeg', data: withoutExif(stream.contents), width: width.asNumber(), height: height.asNumber() }
  }
  if (filter !== name('FlateDecode') || !(bits instanceof PDFNumber) || bits.asNumber() !== 8) return null
  try {
    const data = decodePDFRawStream(stream).decode()
    const size = width.asNumber() * height.asNumber() * channels
    return data.length >= size
      ? { kind: 'raw', data, channels, width: width.asNumber(), height: height.asNumber() }
      : null
  } catch {
    return null
  }
}

async function shrinkImages(
  doc: PDFDocument,
  level: 'balanced' | 'strong',
  recode: Recode,
  progress?: (done: number, total: number) => void
): Promise<void> {
  const { dpi, quality } = SETTINGS[level]
  const images = [...reach(doc)]
  for (const [i, [ref, side]] of images.entries()) {
    progress?.(i, images.length)
    const stream = doc.context.lookup(ref)
    if (!(stream instanceof PDFRawStream)) continue
    const source = readImage(stream)
    if (!source) continue
    const width = (stream.dict.lookup(name('Width')) as PDFNumber).asNumber()
    const height = (stream.dict.lookup(name('Height')) as PDFNumber).asNumber()
    const scale = Math.min(1, ((side / 72) * dpi) / Math.max(width, height))
    const target = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality }
    const jpeg = await recode(source, target)
    if (!jpeg || jpeg.length >= stream.contents.length) continue
    const dict = stream.dict.clone(doc.context)
    for (const key of ['DecodeParms', 'ColorSpace', 'Filter', 'Length']) dict.delete(name(key))
    dict.set(name('Filter'), name('DCTDecode'))
    dict.set(name('ColorSpace'), name('DeviceRGB'))
    dict.set(name('BitsPerComponent'), PDFNumber.of(8))
    dict.set(name('Width'), PDFNumber.of(target.width))
    dict.set(name('Height'), PDFNumber.of(target.height))
    dict.set(name('Length'), PDFNumber.of(jpeg.length))
    doc.context.assign(ref, PDFRawStream.of(dict, jpeg))
  }
}

// Streams written without any packing are packed.
function pack(doc: PDFDocument): void {
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.dict.has(name('Filter'))) continue
    // Metadata stays readable by other programs.
    if (object.dict.get(name('Type')) === name('Metadata')) continue
    const packed = doc.context.flateStream(object.contents)
    for (const [key, value] of object.dict.entries()) if (key !== name('Length')) packed.dict.set(key, value)
    doc.context.assign(ref, packed)
  }
}

// If the result is not smaller the bytes given are returned as they are.
export async function compress(
  bytes: Uint8Array,
  level: Level,
  recode: Recode,
  progress?: (done: number, total: number) => void,
  password?: string,
  owner?: string
): Promise<Compressed> {
  const security = await readSecurity(bytes)
  const doc = await openPdf(bytes, password)
  await doc.flush()
  prune(doc)
  if (level !== 'light') await shrinkImages(doc, level, recode, progress)
  prune(doc)
  pack(doc)
  const out = await savePdf(doc, security && { ...security, ref: null }, password, owner)
  const best = out.length < bytes.length ? out : bytes
  return { bytes: best, before: bytes.length, after: best.length }
}

// The recoder of the worker: it has a canvas but no page.
export const canvasRecode: Recode = async (source, { width, height, quality }) => {
  try {
    let from: ImageBitmap
    if (source.kind === 'jpeg') {
      from = await createImageBitmap(new Blob([source.data.slice()], { type: 'image/jpeg' }), { imageOrientation: 'none' })
      // Anything but the size the PDF states would be squashed into it.
      if (from.width !== source.width || from.height !== source.height) {
        from.close()
        return null
      }
    } else {
      const rgba = new Uint8ClampedArray(source.width * source.height * 4)
      const { data, channels } = source
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += channels) {
        rgba[i] = data[j]
        rgba[i + 1] = data[channels === 3 ? j + 1 : j]
        rgba[i + 2] = data[channels === 3 ? j + 2 : j]
        rgba[i + 3] = 255
      }
      from = await createImageBitmap(new ImageData(rgba, source.width, source.height))
    }
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(from, 0, 0, width, height)
    from.close()
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    return new Uint8Array(await blob.arrayBuffer())
  } catch (error) {
    // A picture the browser cannot read is left as it is.
    console.warn(error)
    return null
  }
}
