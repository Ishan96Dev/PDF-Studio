import { describe, expect, it } from 'vitest'
import { alignPages, compareWords } from '../../src/renderer/src/features/inspect/compare'

const words = (...pages: string[]) =>
  pages.map((text, p) =>
    text.split(' ').filter(Boolean).map((t, i) => ({ text: t, page: p + 1, rects: [{ x: i * 10, y: 0, w: 9, h: 9 }] }))
  )

describe('compareWords', () => {
  it('finds nothing in the same text', () => {
    expect(compareWords(words('the rent is due'), words('the rent is due'))).toEqual([])
  })

  it('names what was changed, added and removed', () => {
    const changes = compareWords(
      words('rent is 100 a month', 'no pets allowed here'),
      words('rent is 120 a month', 'no pets here at all')
    )
    expect(changes.map((c) => [c.kind, c.left.text, c.right.text])).toEqual([
      ['changed', '100', '120'],
      ['removed', 'allowed', ''],
      ['added', '', 'at all']
    ])
    expect(changes[1]).toMatchObject({ left: { page: 2 }, right: { page: 2, rects: [] } })
    expect(changes[2].left).toMatchObject({ page: 2, rects: [] })
  })

  it('stops where the texts have too little in common', () => {
    const many = (prefix: string) => words(Array.from({ length: 50 }, (_, i) => prefix + i).join(' '))
    expect(() => compareWords(many('a'), many('b'), 10)).toThrow('too different')
  })
})

describe('alignPages', () => {
  it('pairs pages by their text, whatever was put in between', () => {
    expect(alignPages(['a', 'b', 'c'], ['a', 'new', 'b', 'c'])).toEqual([
      [1, 1],
      [null, 2],
      [2, 3],
      [3, 4]
    ])
    expect(alignPages(['a', 'b', 'c'], ['a', 'B!', 'c'])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3]
    ])
    expect(alignPages(['a', 'b'], ['a'])).toEqual([
      [1, 1],
      [2, null]
    ])
  })
})
