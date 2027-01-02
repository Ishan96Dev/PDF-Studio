import { readFileSync } from 'node:fs'
import type { Appearance } from '../shared/api'
import { writeJson } from './json'

const OPTIONS: { [K in keyof Appearance]: readonly Appearance[K][] } = {
  mode: ['light', 'dark', 'system'],
  accent: ['coral', 'teal', 'violet', 'amber'],
  density: ['comfortable', 'compact'],
  background: ['plain', 'grain', 'dots']
}

const DEFAULTS: Appearance = {
  mode: 'system',
  accent: 'coral',
  density: 'comfortable',
  background: 'plain'
}

const KEYS = Object.keys(OPTIONS) as (keyof Appearance)[]

// Keeps each known value and replaces anything else with its default.
function sanitize(value: unknown): Appearance {
  const source = (value ?? {}) as Record<string, unknown>
  return Object.fromEntries(
    KEYS.map((key) => {
      const allowed: readonly unknown[] = OPTIONS[key]
      return [key, allowed.includes(source[key]) ? source[key] : DEFAULTS[key]]
    })
  ) as Appearance
}

export function isAppearance(value: unknown): value is Appearance {
  if (typeof value !== 'object' || value === null) return false
  const clean = sanitize(value)
  return KEYS.every((key) => clean[key] === (value as Appearance)[key])
}

export function readSettings(file: string): Appearance {
  try {
    return sanitize(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return { ...DEFAULTS }
  }
}

export function writeSettings(file: string, value: Appearance): void {
  writeJson(file, sanitize(value))
}
