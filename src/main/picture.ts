import { MAX_PIXELS, MAX_SIDE } from '../shared/images'

const PNG_START = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR', 'latin1')

// A PNG the view could have made. Its size is read from the header, so that a
// small file cannot ask for a huge picture to be decoded.
export function pictureFrom(value: unknown, maxBytes: number): Buffer | null {
  if (!(value instanceof Uint8Array) || value.byteLength < 24 || value.byteLength > maxBytes) return null
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (!bytes.subarray(0, PNG_START.length).equals(PNG_START)) return null
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  const fits = width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS
  return fits ? bytes : null
}
