import { describe, expect, it } from 'vitest'
import { safeFileName } from '../../src/main/files'

describe('safeFileName', () => {
  it.each([
    ['..\\..\\evil.exe', 'evil.exe'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\Windows\\System32\\calc.exe', 'calc.exe'],
    ['inventory.txt', 'inventory.txt'],
    ['résumé ü 日本.pdf', 'résumé ü 日本.pdf'],
    ['CON.txt', '_CON.txt'],
    ['nul', '_nul'],
    ['Lpt1.tar.gz', '_Lpt1.tar.gz'],
    ['COM¹.log', '_COM¹.log'],
    ['aux .txt', '_aux .txt'],
    ['console.txt', 'console.txt'],
    ['', 'attachment'],
    ['..', 'attachment'],
    ['folder\\', 'attachment'],
    ['  . ', 'attachment'],
    ['a<b>c:d"e|f?g*h.txt', 'a_b_c_d_e_f_g_h.txt'],
    ['line\nbreak\u0000.txt', 'linebreak.txt'],
    // A right-to-left override would show "gnp.exe" as "exe.png".
    ['photo\u202Egnp.exe', 'photognp.exe'],
    ['trailing.exe. . ', 'trailing.exe']
  ])('%j becomes %j', (name, safe) => {
    expect(safeFileName(name)).toBe(safe)
  })

  it('cuts a very long name and keeps its ending', () => {
    const safe = safeFileName(`${'a'.repeat(1000)}.pdf`)
    expect(safe).toHaveLength(200)
    expect(safe.endsWith('a.pdf')).toBe(true)
    expect(safeFileName('b'.repeat(1000))).toHaveLength(200)
    // Half of a character is no character.
    expect(safeFileName('😀'.repeat(300))).not.toMatch(/\p{Cs}/u)
  })
})
