// Saved signatures: one file, encrypted for the Windows user.
import { randomUUID } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import type { SavedSignature, SignatureKind } from '../../shared/features/annotate'

type Cipher = {
  isEncryptionAvailable(): boolean
  encryptString(text: string): Buffer
  decryptString(data: Buffer): string
}

export type SignatureStore = {
  list(): Promise<SavedSignature[]>
  save(value: unknown): Promise<SavedSignature>
  remove(value: unknown): Promise<void>
}

const MAX_PNG = 2 * 1024 * 1024
const MAX_NAME = 100
const MAX_SAVED = 20
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

type Kept = { id: string; kind: SignatureKind; name: string; png: string }

export function createSignatureStore(file: string, cipher: Cipher): SignatureStore {
  let turn: Promise<unknown> = Promise.resolve()
  // One read or write at a time, so that none is lost.
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = turn.then(work, work)
    turn = next.catch(() => {})
    return next
  }

  const read = async (): Promise<Kept[]> => {
    try {
      const kept = JSON.parse(cipher.decryptString(await readFile(file))) as unknown
      return Array.isArray(kept) ? (kept as Kept[]) : []
    } catch (error) {
      // No file yet, or one this user cannot read.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Saved signatures could not be read')
      return []
    }
  }

  const write = async (kept: Kept[]): Promise<void> => {
    if (!cipher.isEncryptionAvailable()) throw new Error("Windows can't encrypt signatures on this account, so none are saved.")
    await writeFile(`${file}.tmp`, cipher.encryptString(JSON.stringify(kept)))
    await rename(`${file}.tmp`, file)
  }

  const open = ({ id, kind, name, png }: Kept): SavedSignature => ({
    id,
    kind,
    name,
    png: new Uint8Array(Buffer.from(png, 'base64'))
  })

  return {
    list: () => inTurn(async () => (await read()).map(open)),

    save: async (value) => {
      const { png, kind, name } = (value ?? {}) as Record<string, unknown>
      const isPng = png instanceof Uint8Array && png.length <= MAX_PNG && PNG_MAGIC.every((b, i) => png[i] === b)
      if (!isPng || (kind !== 'signature' && kind !== 'initials')) throw new Error('Invalid signature')
      if (typeof name !== 'string' || name.length > MAX_NAME) throw new Error('Invalid signature')
      return inTurn(async () => {
        const kept = await read()
        if (kept.length >= MAX_SAVED) throw new Error(`Only ${MAX_SAVED} signatures can be saved. Remove one first.`)
        const entry: Kept = { id: randomUUID(), kind, name, png: Buffer.from(png as Uint8Array).toString('base64') }
        await write([...kept, entry])
        return open(entry)
      })
    },

    remove: async (id) => {
      if (typeof id !== 'string') throw new Error('Invalid signature')
      return inTurn(async () => write((await read()).filter((s) => s.id !== id)))
    }
  }
}
