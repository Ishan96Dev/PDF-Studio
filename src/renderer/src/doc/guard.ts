// Asks before the first edit of a file that an edit would harm: one with a
// digital signature, or with a password the app cannot keep.
import { confirm } from '../app/confirm'
import { runTask } from '../edit/client'
import type { Passwords } from '../edit/passwords'
import { useSessions, type Session } from './session'

// The user said no. Not a fault, so nothing is reported.
export class Declined extends Error {
  override name = 'Declined'
  constructor() {
    super('Nothing was changed.')
  }
}

// These give the file new protection, so there is none of the old to lose.
const REPLACES = ['protect.setPassword', 'protect.unlock', 'organize.setPassword', 'organize.removePassword']

const has = (bytes: Uint8Array, pattern: RegExp): boolean => pattern.test(new TextDecoder('latin1').decode(bytes))

const find = (id: string): Session => {
  const session = useSessions.getState().sessions.find((s) => s.id === id)
  if (!session) throw new Error('That document is closed.')
  return session
}

async function agree(title: string, message: string): Promise<void> {
  const choice = await confirm({
    title,
    message,
    actions: [
      { id: 'cancel', label: 'Cancel' },
      { id: 'edit', label: 'Edit anyway', primary: true }
    ]
  })
  if (choice !== 'edit') throw new Declined()
}

export async function permit(id: string, type?: string): Promise<void> {
  const { update } = useSessions.getState()
  let session = find(id)
  if (!session.agreed.signature && has(session.bytes, /\/ByteRange\s*\[/)) {
    await agree(
      'This file is digitally signed',
      'Any change breaks the signature. Saving will offer a new file, so that the signed one can be kept.'
    )
    session = find(id)
    update(id, { agreed: { ...session.agreed, signature: true }, breaksSignature: true })
    session = find(id)
  }
  if (type && REPLACES.includes(type)) return
  const snapshot = session.history.current
  if (session.agreed.protection || snapshot.owner !== undefined || !has(session.bytes, /\/Encrypt\b/)) return
  const { bytes, password } = session
  const known = await runTask<Passwords | null>('core.analyse', { bytes, password })
  if (!known) return
  if (known.user === undefined) {
    await agree(
      'The password to open cannot be kept',
      'This file was opened with its owner password, and its password to open cannot be recovered. After an edit, the password you typed will both open the file and lift its limits.'
    )
  } else if (known.owner === undefined) {
    await agree(
      'The owner password cannot be kept',
      'This file is protected with an owner password that PDF Studio does not have. An edited copy keeps the password to open and the limits, but that owner password will no longer work. To keep it, cancel and open the file with the owner password.'
    )
  }
  // What opens the file from here on, and what lifts its limits.
  snapshot.password = known.user === undefined ? password : known.user || undefined
  snapshot.owner = known.owner
  update(id, { password: snapshot.password, agreed: { ...find(id).agreed, protection: true } })
}
