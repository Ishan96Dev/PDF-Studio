import { MAX_PIXELS, MAX_SIDE } from '../shared/images'

const PNG_START = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR', 'latin1')

const fits = (width: number, height: number): boolean =>
  width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS

// The markers that head a frame and give its size: C0 to CF, less three others.
const isFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)

// A JPEG the view could have made, its size read from its frame header for the
// same reason.
export function jpegFrom(value: unknown, maxBytes: number): Buffer | null {
  if (!(value instanceof Uint8Array) || value.byteLength < 4 || value.byteLength > maxBytes) return null
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  // Segment by segment: a marker, then a length that counts itself.
  for (let at = 2; at + 9 <= bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2)) {
    if (isFrame(bytes[at + 1])) return fits(bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)) ? bytes : null
  }
  return null
}

// A PNG the view could have made. Its size is read from the header, so that a
// small file cannot ask for a huge picture to be decoded.
export function pictureFrom(value: unknown, maxBytes: number): Buffer | null {
  if (!(value instanceof Uint8Array) || value.byteLength < 24 || value.byteLength > maxBytes) return null
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (!bytes.subarray(0, PNG_START.length).equals(PNG_START)) return null
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  return fits(width, height) ? bytes : null
}
