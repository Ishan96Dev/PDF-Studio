// Pictures into pages.
import { PDFDocument } from '@cantoo/pdf-lib'

export type PictureType = 'png' | 'jpg' | 'webp'

export function pictureType(bytes: Uint8Array): PictureType | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  const text = String.fromCharCode(...bytes.subarray(0, 12))
  return text.startsWith('RIFF') && text.endsWith('WEBP') ? 'webp' : null
}

// How a camera says a JPEG is to be turned, 1 to 8; 1 is as it is.
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 2
  while (at + 4 <= view.byteLength && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1)
    const length = view.getUint16(at + 2)
    if (marker === 0xe1 && at + 18 <= view.byteLength && view.getUint32(at + 4) === 0x45786966) {
      const tiff = at + 10
      const little = view.getUint16(tiff) === 0x4949
      const first = tiff + view.getUint32(tiff + 4, little)
      if (first + 2 > view.byteLength) return 1
      const count = view.getUint16(first, little)
      for (let i = 0; i < count && first + 14 + i * 12 <= view.byteLength; i++) {
        const entry = first + 2 + i * 12
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little) || 1
      }
      return 1
    }
    if (marker === 0xda) break
    at += 2 + length
  }
  return 1
}

// The same JPEG without its camera notes, the orientation among them.
export function withoutExif(bytes: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]
  let at = 2
  let dropped = false
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
    const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
    const exif = bytes[at + 1] === 0xe1 && String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === 'Exif'
    if (exif) dropped = true
    else kept.push(bytes.subarray(at, end))
    at = end
  }
  if (!dropped) return bytes
  kept.push(bytes.subarray(at))
  const out = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of kept) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export type PageChoice = 'fit' | 'a4' | 'letter'
const SHEETS = { a4: [595.28, 841.89], letter: [612, 792] }

export type Picture = { name: string; bytes: Uint8Array }

// One page for each picture, in order. PNG and JPEG only: the page turns others
// into these first. A 'fit' page is the picture at 96 dots to the inch.
export async function imagesToPdf(
  { images, page, margin }: { images: Picture[]; page: PageChoice; margin: number },
  progress?: (done: number, total: number) => void
): Promise<Uint8Array> {
  if (!images.length) throw new Error('Choose at least one picture.')
  const doc = await PDFDocument.create()
  const edge = Math.min(200, Math.max(0, Number(margin) || 0))
  for (const [i, { name, bytes }] of images.entries()) {
    const type = pictureType(bytes)
    let picture
    try {
      if (type === 'png') picture = await doc.embedPng(bytes)
      else if (type === 'jpg') picture = await doc.embedJpg(bytes)
    } catch (error) {
      console.error(error)
    }
    if (!picture) throw new Error(`${name} isn't a picture that can be read.`)
    const own = [picture.width * 0.75, picture.height * 0.75]
    let sheet = [own[0] + 2 * edge, own[1] + 2 * edge]
    let [w, h] = own
    if (page !== 'fit') {
      const [short, long] = SHEETS[page]
      sheet = picture.width > picture.height ? [long, short] : [short, long]
      const s = Math.min((sheet[0] - 2 * edge) / w, (sheet[1] - 2 * edge) / h)
      ;[w, h] = [w * s, h * s]
    }
    doc
      .addPage([sheet[0], sheet[1]])
      .drawImage(picture, { x: (sheet[0] - w) / 2, y: (sheet[1] - h) / 2, width: w, height: h })
    progress?.(i + 1, images.length)
  }
  return doc.save()
}
