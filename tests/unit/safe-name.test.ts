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
    ['trailing.exe. . ', 'trailing.exe'],
    // The save dialog would put a folder or a value where these are.
    ['%HOMEPATH%.txt', '_HOMEPATH_.txt'],
    // Half a character must not hide a device name or stand for a name.
    ['CON\uD800', '_CON'],
    ['\uD800', 'attachment'],
    ['nul.\uDC00 ', '_nul'],
    // Nothing invisible, and no run of spaces to push the ending out of sight.
    [`CON${' '.repeat(300)}y.txt`, 'CON y.txt'],
    ['invoice.pdf \u3000\u00A0\u2800  .exe', 'invoice.pdf .exe'],
    ['in\u200Bvoi\u00ADce\uFEFF\u2060.p\u200Ddf\u3164.exe', 'invoice.pdf.exe']
  ])('%j becomes %j', (name, safe) => {
    expect(safeFileName(name)).toBe(safe)
  })

  it('cuts the middle out of a very long name, so its ending still shows', () => {
    const safe = safeFileName(`${'a'.repeat(1000)}.pdf.exe`)
    expect(safe).toHaveLength(200)
    expect(safe).toMatch(/^a+…a*\.pdf\.exe$/)
    expect(safeFileName(`x.${'e'.repeat(300)}.scr`).endsWith('.scr')).toBe(true)
    expect(safeFileName('b'.repeat(1000))).toHaveLength(200)
    // Half of a character is no character.
    for (const start of ['', 'x']) {
      const emoji = safeFileName(`${start}${'😀'.repeat(300)}.txt`)
      expect(emoji).not.toMatch(/\p{Cs}/u)
      expect(emoji.length).toBeLessThanOrEqual(200)
    }
  })

  it('leaves no trailing space or dot, and gives the same name twice over', () => {
    for (const name of [
      'a'.repeat(199) + ' . . ' + 'b'.repeat(50) + ' . ',
      'a'.repeat(150) + ' .'.repeat(100),
      `CON.${'x'.repeat(300)}`,
      `${'. '.repeat(300)}z`
    ]) {
      const safe = safeFileName(name)
      expect(safe).not.toMatch(/[\s.]$/)
      expect(safe.length).toBeLessThanOrEqual(200)
      expect(safeFileName(safe)).toBe(safe)
    }
  })
})
