import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSignatureStore } from '../../src/main/features/signatureStore'

let dir: string
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'pdfstudio-sig-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

// Stands in for Windows: scrambles, so plain text never reaches the disk.
const cipher = {
  isEncryptionAvailable: () => true,
  encryptString: (text: string) => Buffer.from(Buffer.from(text).map((b) => b ^ 0x5a)),
  decryptString: (data: Buffer) => Buffer.from(data.map((b) => b ^ 0x5a)).toString()
}
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const file = () => join(dir, 'signatures.dat')

describe('saved signatures', () => {
  it('keeps them encrypted and gives them back', async () => {
    const store = createSignatureStore(file(), cipher)
    expect(await store.list()).toEqual([])
    const saved = await store.save({ png, kind: 'signature', name: 'Rowan Vale' })
    expect(readFileSync(file()).toString()).not.toContain('Rowan')
    const again = createSignatureStore(file(), cipher)
    expect(await again.list()).toEqual([{ id: saved.id, kind: 'signature', name: 'Rowan Vale', png }])
    await again.remove(saved.id)
    expect(await again.list()).toEqual([])
  })

  it('refuses what is not a signature', async () => {
    const store = createSignatureStore(file(), cipher)
    for (const bad of [null, {}, { png: 'x', kind: 'signature', name: '' }, { png: new Uint8Array(4), kind: 'signature', name: '' },
      { png, kind: 'other', name: '' }, { png, kind: 'initials', name: 'x'.repeat(500) }]) {
      await expect(store.save(bad)).rejects.toThrow()
    }
    await expect(store.remove(5)).rejects.toThrow()
  })

  it('will not write them in the clear, and starts afresh from an unreadable file', async () => {
    const none = createSignatureStore(file(), { ...cipher, isEncryptionAvailable: () => false })
    await expect(none.save({ png, kind: 'signature', name: '' })).rejects.toThrow('encrypt')
    writeFileSync(file(), 'junk')
    expect(await createSignatureStore(file(), cipher).list()).toEqual([])
  })

  it('does not lose one when two are saved at once', async () => {
    const store = createSignatureStore(file(), cipher)
    await Promise.all([store.save({ png, kind: 'signature', name: 'a' }), store.save({ png, kind: 'initials', name: 'b' })])
    expect(await store.list()).toHaveLength(2)
  })
})
