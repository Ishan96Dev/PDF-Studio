import { describe, expect, it } from 'vitest'
import { parsePageRange } from '../../src/renderer/src/read/pageRange'

describe('parsePageRange', () => {
  it('reads pages and ranges', () => {
    expect(parsePageRange('1-3,5', 6)).toEqual([1, 2, 3, 5])
    expect(parsePageRange(' 2 - 4 , 6 ', 6)).toEqual([2, 3, 4, 6])
    expect(parsePageRange('6', 6)).toEqual([6])
  })

  it('takes no text as every page', () => {
    expect(parsePageRange('', 6)).toEqual([1, 2, 3, 4, 5, 6])
    expect(parsePageRange('   ', 3)).toEqual([1, 2, 3])
  })

  it('prints each page once, in order', () => {
    expect(parsePageRange('5,1-3,2', 6)).toEqual([1, 2, 3, 5])
  })

  it.each(['3-1', '0', '7', 'a', '1-', '-2', '1,', ',', '1-2-3', '1.5', '1e1', '0-2', '5-7', '1 2'])(
    'refuses %j',
    (text) => expect(parsePageRange(text, 6)).toBeNull()
  )

  it('refuses text too long to be a real range', () => {
    expect(parsePageRange('1-1000,'.repeat(100_000) + '1', 1000)).toBeNull()
  })
})
