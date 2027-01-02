import { describe, expect, it } from 'vitest'
import { findMatches } from '../../src/renderer/src/read/search'
import { countWords } from '../../src/renderer/src/read/stats'

const o = { wholeWord: false, matchCase: false, pattern: false }
const p = { ...o, pattern: true }

describe('findMatches', () => {
  it('ignores case and finds inside words unless told otherwise', () => {
    expect(findMatches(['Rent rent parent'], 'rent', o).matches).toHaveLength(3)
    expect(findMatches(['Rent rent parent'], 'rent', { ...o, wholeWord: true }).matches).toHaveLength(2)
    expect(findMatches(['Rent rent'], 'Rent', { ...o, matchCase: true }).matches).toHaveLength(1)
  })

  it('takes plain text literally', () => {
    expect(findMatches(['a.b axb'], 'a.b', o).matches).toHaveLength(1)
    expect(findMatches(['(a) [b] c+ \\d $e ^f'], '[b] c+ \\d $e ^f', o).matches).toHaveLength(1)
  })

  it('says where each match is, page by page', () => {
    expect(findMatches(['one', 'two one'], 'one', o).matches).toEqual([
      { page: 1, start: 0, end: 3 },
      { page: 2, start: 4, end: 7 }
    ])
  })

  it('finds words split across lines', () => {
    expect(findMatches(['the monthly\nrent'], 'monthly rent', o).matches).toEqual([{ page: 1, start: 4, end: 16 }])
  })

  it('knows letters of other alphabets are part of a word', () => {
    expect(findMatches(['été étés cité'], 'été', { ...o, wholeWord: true }).matches).toHaveLength(1)
    expect(findMatches(['rent_due rent2 (rent)'], 'rent', { ...o, wholeWord: true }).matches).toHaveLength(1)
  })

  it('says a broken pattern is not valid', () => {
    expect(findMatches(['x'], '(', p).error).toBe("That pattern isn't valid.")
    // Not made valid by what whole word wraps around it.
    expect(findMatches(['x'], 'a)|(b', { ...p, wholeWord: true }).error).toBe("That pattern isn't valid.")
  })

  it('skips matches of no length', () => {
    expect(findMatches(['bbb'], 'a*', p).matches).toHaveLength(0)
    expect(findMatches(['baab'], 'a*', p).matches).toEqual([{ page: 1, start: 1, end: 3 }])
    expect(findMatches(['ab'], '^|$|\\b', p).matches).toHaveLength(0)
  })

  it('finds nothing for nothing', () => {
    expect(findMatches(['abc'], '', o)).toEqual({ matches: [], truncated: false })
  })

  it('stops at the limit and says there were more', () => {
    const many = findMatches(['a'.repeat(6000)], 'a', o)
    expect(many.matches).toHaveLength(5000)
    expect(many.truncated).toBe(true)
    expect(findMatches(['aaa'], 'a', o, 3).truncated).toBe(false)
    expect(findMatches(['aa', 'aa'], 'a', o, 3)).toMatchObject({ truncated: true })
  })
})

describe('countWords', () => {
  it('counts across lines and pages', () => {
    expect(countWords(['one two\nthree', ''])).toBe(3)
  })

  it('does not count marks standing alone', () => {
    expect(countWords(['Trust  |  14 Harbour Lane - yes, 1,150.'])).toBe(6)
  })
})
