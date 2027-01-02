import { describe, expect, it } from 'vitest'
import { jpegFrom } from '../../src/main/picture'

const SOI = [0xff, 0xd8]
// A marker segment: its length counts itself.
const segment = (marker: number, body: number[] = [0, 0]): number[] => [0xff, marker, 0, body.length + 2, ...body]
// A baseline frame header for an 8 by 8 grey picture.
const FRAME = segment(0xc0, [8, 0, 8, 0, 8, 1, 1, 0x11, 0])

const read = (...parts: number[][]): Buffer | null => jpegFrom(Uint8Array.from(parts.flat()), 1024)

describe('jpegFrom', () => {
  it('reads the size past the usual segments', () => {
    expect(read(SOI, segment(0xe0), segment(0xdb), segment(0xc4), FRAME)).not.toBeNull()
  })

  // A decoder reads each of these another way than as "skip this many bytes",
  // so it could reach a different frame header than the one checked here.
  it.each([
    ['a stuffed zero', 0x00],
    ['a stand-alone TEM', 0x01],
    ['a reserved marker', 0xbf],
    ['a fill byte', 0xff],
    ['a restart marker', 0xd0],
    ['a second start of image', 0xd8],
    ['an end of image', 0xd9],
    ['a scan before any frame', 0xda]
  ])('refuses %s', (_name, marker) => {
    expect(read(SOI, segment(marker), FRAME)).toBeNull()
  })

  it.each([0, 1])('refuses a segment length of %i', (length) => {
    expect(read(SOI, [0xff, 0xe0, 0, length], FRAME)).toBeNull()
  })
})
