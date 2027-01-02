import { describe, expect, it } from 'vitest'
import { itemsToWords, toPdfWords } from '../../src/renderer/src/features/inspect/words'

const item = (str: string, x: number, y: number, width: number, height = 10) => ({
  str,
  width,
  height,
  transform: [height, 0, 0, height, x, y]
})

describe('itemsToWords', () => {
  it('splits a run into words with boxes along it', () => {
    const words = itemsToWords([item('ab cd', 100, 200, 50)], 2)
    expect(words.map((w) => w.text)).toEqual(['ab', 'cd'])
    expect(words[0].page).toBe(2)
    expect(words[0].rects[0]).toEqual({ x: 100, y: 198, w: 20, h: 10 })
    expect(words[1].rects[0].x).toBe(130)
  })

  it('joins a word broken into runs, and not words set apart', () => {
    const words = itemsToWords([item('Ten', 0, 0, 30), item('ant', 30, 0, 30), item('pays', 70, 0, 40)], 1)
    expect(words.map((w) => w.text)).toEqual(['Tenant', 'pays'])
    expect(words[0].rects).toHaveLength(2)
  })

  it('follows text set at an angle', () => {
    const [word] = itemsToWords([{ str: 'up', width: 20, height: 10, transform: [0, 10, -10, 0, 50, 60] }], 1)
    expect(word.rects[0]).toEqual({ x: 42, y: 60, w: 10, h: 20 })
  })
})

describe('toPdfWords', () => {
  it('places recognised words in points', () => {
    // Two pixels to the point, on a page 400 points high.
    const toPdf = (x: number, y: number): [number, number] => [x / 2, 400 - y / 2]
    const [word] = toPdfWords(
      [{ text: 'Rent', x0: 100, y0: 80, x1: 180, y1: 104, baseline: 100, baselineEnd: 100, height: 24, confidence: 90 }],
      toPdf,
      2
    )
    expect(word).toEqual({ text: 'Rent', x: 50, y: 350, width: 40, size: 12, angle: 0 })
  })
})
