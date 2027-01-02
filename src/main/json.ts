import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  // Write beside the file and rename, so a crash cannot leave half a file.
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(value, null, 2))
  renameSync(temp, file)
}
