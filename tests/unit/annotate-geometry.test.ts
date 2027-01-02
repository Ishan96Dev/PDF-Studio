import { describe, expect, it } from 'vitest'
import {
  boxAt,
  calibrate,
  distance,
  formatMeasure,
  mapPoint,
  mergeLineRects,
  pathLength,
  placeOn,
  polygonArea,
  quadOf,
  visualSize
} from '../../src/renderer/src/features/annotate/geometry'

describe('upright boxes on turned pages', () => {
  // A 100 by 20 box hung from a point, as seen on screen.
  it.each([
    [0, { x: 50, y: 30, w: 100, h: 20 }],
    [90, { x: 50, y: 50, w: 20, h: 100 }],
    [180, { x: -50, y: 50, w: 100, h: 20 }],
    [270, { x: 30, y: -50, w: 20, h: 100 }]
  ] as const)('at %i degrees', (turn, rect) => {
    expect(boxAt([50, 50], 100, 20, turn)).toEqual(rect)
    expect(visualSize(rect, turn)).toEqual([100, 20])
  })

  it('orders a quad as the text is read', () => {
    const r = { x: 10, y: 20, w: 30, h: 5 }
    expect(quadOf(r, 0)).toEqual([10, 25, 40, 25, 10, 20, 40, 20])
    // Displayed upright after a quarter turn: the text's top is towards -x.
    expect(quadOf(r, 90)).toEqual([10, 20, 10, 25, 40, 20, 40, 25])
    expect(quadOf(r, 180)).toEqual([40, 20, 10, 20, 40, 25, 10, 25])
    expect(quadOf(r, 270)).toEqual([40, 25, 40, 20, 10, 25, 10, 20])
  })

  it('maps points from one rectangle into another', () => {
    expect(mapPoint([15, 25], { x: 10, y: 20, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 40 })).toEqual([10, 20])
    expect(mapPoint([10, 5], { x: 10, y: 5, w: 0, h: 10 }, { x: 3, y: 4, w: 0, h: 10 })).toEqual([3, 4])
  })

  it('joins the pieces of a line of selected text', () => {
    const merged = mergeLineRects([
      { left: 10, top: 10, width: 20, height: 10 },
      { left: 31, top: 11, width: 20, height: 10 },
      { left: 10, top: 40, width: 20, height: 10 }
    ])
    expect(merged).toEqual([
      { left: 10, top: 10, width: 41, height: 11 },
      { left: 10, top: 40, width: 20, height: 10 }
    ])
  })

  it('puts a box at the same place on another page, however it is turned or cropped', () => {
    const from = { box: { x: 0, y: 0, w: 600, h: 800 }, turn: 0 as const }
    const rect = { x: 400, y: 50, w: 100, h: 40 }
    // Same kind of page, cropped: the same distance from the top left as seen.
    expect(placeOn(rect, from, { box: { x: 20, y: 10, w: 600, h: 800 }, turn: 0 })).toEqual({ x: 420, y: 60, w: 100, h: 40 })
    // A page turned a quarter: same look on screen.
    const turned = placeOn(rect, from, { box: { x: 0, y: 0, w: 800, h: 600 }, turn: 90 })
    expect(turned).toEqual({ x: 710, y: 400, w: 40, h: 100 })
    // Never off a smaller page.
    const small = placeOn(rect, from, { box: { x: 0, y: 0, w: 200, h: 200 }, turn: 0 })
    expect(small).toEqual({ x: 100, y: 0, w: 100, h: 40 })
  })
})

describe('measuring', () => {
  it('finds lengths and areas', () => {
    expect(distance([0, 0], [3, 4])).toBe(5)
    expect(pathLength([[0, 0], [3, 4], [3, 14]])).toBe(15)
    expect(polygonArea([[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(100)
    expect(polygonArea([[0, 0], [0, 10], [10, 10], [10, 0]])).toBe(100)
  })

  it('scales what it reports, by length and by area', () => {
    // By default paper size: 72 points to the inch.
    expect(formatMeasure('distance', 72, null)).toBe('25.4 mm')
    // 100 points on the page stand for 5 metres.
    const scale = calibrate(100, 5, 'm')!
    expect(formatMeasure('distance', 200, scale)).toBe('10 m')
    expect(formatMeasure('area', 10000, scale)).toBe('25 m²')
    expect(calibrate(0, 5, 'm')).toBeNull()
    expect(calibrate(100, -1, 'm')).toBeNull()
  })
})
