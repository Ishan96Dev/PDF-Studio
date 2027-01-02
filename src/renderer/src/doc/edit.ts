// Changing, undoing and saving the open documents. Everything that touches one
// document waits its turn.
import { confirm } from '../app/confirm'
import { runOp, type RunOptions } from '../edit/client'
import type { EditOp, Snapshot } from '../edit/types'
import { outputChecks } from './checks'
import { commitDrafts } from './drafts'
import { permit } from './guard'
import { useSessions, type Session } from './session'

const queues = new Map<string, Promise<unknown>>()

function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(id) ?? Promise.resolve()).then(work, work)
  queues.set(id, next.catch(() => {}))
  return next
}

const find = (id: string): Session => {
  const session = useSessions.getState().sessions.find((s) => s.id === id)
  if (!session) throw new Error('That document is closed.')
  return session
}

// Puts new bytes on show as one undo step.
const commit = (id: string, snapshot: Snapshot): Promise<void> =>
  useSessions.getState().show(id, snapshot, (history) => history.push(snapshot))

// Runs an edit registered in a feature's ops.ts.
export function applyEdit(id: string, op: EditOp, options: RunOptions = {}): Promise<void> {
  return inTurn(id, async () => {
    await permit(id, op.type)
    options.signal?.throwIfAborted()
    const { bytes, password, history } = find(id)
    const result = await runOp(bytes, op, password, options, history.current.owner)
    options.signal?.throwIfAborted()
    await commit(id, result)
  })
}

// For bytes made elsewhere, such as a signature applied by the main process.
export const commitBytes = (
  id: string,
  bytes: Uint8Array,
  password?: string,
  { owner, signing }: { owner?: string; signing?: boolean } = {}
): Promise<void> =>
  inTurn(id, async () => {
    // Signing adds a signature of its own, so there is none to ask about after.
    if (!signing) await permit(id)
    await commit(id, { bytes, password, owner })
    if (signing) {
      const { agreed, update } = { agreed: find(id).agreed, update: useSessions.getState().update }
      update(id, { agreed: { ...agreed, signature: false }, breaksSignature: false })
    }
  })

// Resolves once the edits under way are done.
export const settled = (id: string): Promise<void> => inTurn(id, async () => {})

// Makes a document ready to go out: what is being typed is written in, edits
// under way are done, and what is still to be decided is asked. False if the
// user, or a failed edit, says to stop. With `marks` false nothing is asked.
export async function prepare(id: string, { marks = true }: { marks?: boolean } = {}): Promise<boolean> {
  const check = () => (marks ? outputChecks.map((one) => one(id)) : [])
  // Noted first too: an edit under way can take marks off the screen.
  const early = check()
  if (!(await commitDrafts(id))) return false
  await settled(id)
  const asks = check().flatMap((ask, i) => early[i] ?? ask ?? [])
  for (const ask of asks) if (!(await ask())) return false
  return true
}

function step(id: string, direction: 'undo' | 'redo'): Promise<void> {
  return inTurn(id, async () => {
    const { history } = find(id)
    const snapshot = history[direction]()
    if (!snapshot) return
    const back = direction === 'undo' ? 'redo' : 'undo'
    // Loaded before it is shown; if that fails, nothing has moved.
    history[back]()
    await useSessions.getState().show(id, snapshot, (h) => h[direction]())
  })
}

export const undo = (id: string): Promise<void> => step(id, 'undo')
export const redo = (id: string): Promise<void> => step(id, 'redo')

async function writeAs(id: string): Promise<boolean> {
  const { name, path, history } = find(id)
  const snapshot = history.current
  const chosen = await window.studio.saveDocumentAs(name, snapshot.bytes, path || undefined)
  if (!chosen) return false
  useSessions.getState().saved(id, snapshot, chosen)
  useSessions.getState().update(id, { breaksSignature: false })
  return true
}

// Resolves false if the user decided not to.
export async function saveAs(id: string, options?: { marks?: boolean }): Promise<boolean> {
  if (!(await prepare(id, options))) return false
  return inTurn(id, () => writeAs(id))
}

export async function save(id: string, options?: { marks?: boolean }): Promise<boolean> {
  if (!(await prepare(id, options))) return false
  return inTurn(id, async () => {
    const { name, path, dirty, overwriteOk, history, breaksSignature } = find(id)
    // A document that has never been a file.
    if (!path) return writeAs(id)
    if (!dirty) return true
    // The signed file is left as it is unless the user picks it again.
    if (breaksSignature) return writeAs(id)
    if (!overwriteOk) {
      const choice = await confirm({
        title: 'Replace the original file?',
        message: `Saving will overwrite ${name}. This cannot be undone once the app is closed.`,
        actions: [
          { id: 'cancel', label: 'Cancel' },
          { id: 'saveAs', label: 'Save as…' },
          { id: 'replace', label: 'Replace', primary: true }
        ]
      })
      if (choice === 'saveAs') return writeAs(id)
      if (choice !== 'replace') return false
    }
    const snapshot = history.current
    await window.studio.save(path, snapshot.bytes)
    useSessions.getState().saved(id, snapshot, path)
    return true
  })
}
