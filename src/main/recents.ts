import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { RecentFile } from '../shared/api'
import { writeJson } from './json'

const LIMIT = 12

export const isPdfPath = (path: string): boolean => /\.pdf$/i.test(path)

// Windows paths are not case-sensitive.
export const samePath = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

export function addRecent(list: RecentFile[], path: string, now: number): RecentFile[] {
  const rest = list.filter((recent) => !samePath(recent.path, path))
  return [{ path, name: basename(path), openedAt: now }, ...rest].slice(0, LIMIT)
}

export function readRecents(file: string): RecentFile[] {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!Array.isArray(value)) return []
    return value
      .filter(
        (r): r is RecentFile =>
          typeof r?.path === 'string' && isPdfPath(r.path) && typeof r.openedAt === 'number'
      )
      .slice(0, LIMIT)
      .map(({ path, openedAt }) => ({ path, name: basename(path), openedAt }))
  } catch {
    return []
  }
}

export function writeRecents(file: string, list: RecentFile[]): void {
  writeJson(file, list)
}
