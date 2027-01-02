import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isAppearance, readSettings, writeSettings } from '../../src/main/settings'

const defaults = { mode: 'system', accent: 'coral', density: 'comfortable', background: 'plain' }
const custom = { mode: 'dark', accent: 'violet', density: 'compact', background: 'grain' } as const

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-'))
  file = join(dir, 'settings.json')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('settings', () => {
  it('returns defaults when the file is missing', () => {
    expect(readSettings(file)).toEqual(defaults)
  })

  it.each(['', '{not json', 'null', '[]', '42'])('returns defaults for corrupt content %j', (text) => {
    writeFileSync(file, text)
    expect(readSettings(file)).toEqual(defaults)
  })

  it('round-trips and leaves only the settings file', () => {
    writeSettings(file, custom)
    expect(readSettings(file)).toEqual(custom)
    expect(readdirSync(dir)).toEqual(['settings.json'])
  })

  it('creates the folder if needed', () => {
    const nested = join(dir, 'a', 'settings.json')
    writeSettings(nested, custom)
    expect(readSettings(nested)).toEqual(custom)
  })

  it('falls back per field for unknown values', () => {
    writeFileSync(file, JSON.stringify({ ...custom, accent: 'magenta' }))
    expect(readSettings(file)).toEqual({ ...custom, accent: 'coral' })
  })

  it('accepts only complete, known values', () => {
    expect(isAppearance(custom)).toBe(true)
    expect(isAppearance({ ...custom, mode: 'sepia' })).toBe(false)
    expect(isAppearance({ mode: 'dark' })).toBe(false)
    expect(isAppearance(null)).toBe(false)
    expect(isAppearance('dark')).toBe(false)
  })
})
