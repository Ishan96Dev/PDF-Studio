// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { endOf, selectedText } from '../../src/renderer/src/view/copy'

describe('selectedText', () => {
  const pages = ['One two\nthree', 'Four five', 'Six seven']

  it('joins the ends to the whole pages between, counting what is not blank', () => {
    expect(selectedText(pages, { page: 1, chars: 3 }, { page: 3, chars: 3 })).toBe('two\nthree\nFour five\nSix')
    expect(selectedText(pages, { page: 2, chars: 0 }, { page: 3, chars: Infinity })).toBe('Four five\nSix seven')
  })

  it('finds an end within a page, and between pages', () => {
    document.body.innerHTML = `<div id="sheet"><section data-page="2"><span data-page-label>Page 2</span><p>Four five</p></section></div>`
    const text = document.querySelector('p')!.firstChild!
    expect(endOf(text, 6, true)).toEqual({ page: 2, chars: 5 })
    const sheet = document.getElementById('sheet')!
    expect(endOf(sheet, 0, false)).toEqual({ page: 2, chars: 0 })
    expect(endOf(sheet, 1, true)).toEqual({ page: 2, chars: Infinity })
    expect(endOf(document.body, 0, false)).toBeUndefined()
  })
})
