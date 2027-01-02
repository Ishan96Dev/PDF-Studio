// What is being typed and is not yet part of the document. While there is any,
// the document counts as unsaved, and it is written in before the document goes
// out.
import { useEffect, useRef } from 'react'
import { useSessions } from './session'

type Draft = { finish(): Promise<boolean> }

const drafts = new Map<string, Set<Draft>>()

const tell = (id: string): void => useSessions.getState().setDrafts(id, drafts.get(id)?.size ?? 0)

export function addDraft(id: string, draft: Draft): () => void {
  const held = drafts.get(id) ?? new Set<Draft>()
  drafts.set(id, held.add(draft))
  tell(id)
  return () => {
    if (!held.delete(draft)) return
    if (!held.size && drafts.get(id) === held) drafts.delete(id)
    tell(id)
  }
}

// Writes every draft of a document into it. False if one could not be.
export async function commitDrafts(id: string): Promise<boolean> {
  const done = await Promise.all([...(drafts.get(id) ?? [])].map((draft) => draft.finish()))
  return done.every(Boolean)
}

// Writes the draft in. Resolving false says it did not work.
type Commit = () => unknown

// One field's draft. `keep` while there is something to lose, `drop` once there
// is not, `finish` to write it in.
export function useDraftSlot(
  sessionId: string,
  // A field whose text stays on screen keeps its draft when writing it fails;
  // one that has closed cannot. Some are written only when asked to be saved,
  // not when they go from the screen.
  { retry = false, onUnmount = true }: { retry?: boolean; onUnmount?: boolean } = {}
) {
  const slot = useRef<ReturnType<typeof createSlot> | null>(null)
  slot.current ??= createSlot(sessionId, retry)
  const held = slot.current
  useEffect(
    () => () => {
      // The document closed without them: the user said so.
      const open = useSessions.getState().sessions.some((s) => s.id === sessionId)
      if (onUnmount && open) void held.finish()
      else held.drop()
    },
    [held, sessionId, onUnmount]
  )
  return held
}

function createSlot(sessionId: string, retry: boolean) {
  let commit: Commit | null = null
  let remove: (() => void) | null = null
  let work: Promise<boolean> | null = null
  const drop = (): void => {
    commit = null
    if (work) return
    remove?.()
    remove = null
  }
  const finish = (): Promise<boolean> => {
    if (work) return work
    const now = commit
    if (!now) return Promise.resolve(true)
    // Called at once, so that the edit is queued before anything that follows.
    let result: unknown
    try {
      result = now()
    } catch (error) {
      result = Promise.reject(error)
    }
    work = Promise.resolve(result)
      .then(
        (value) => value !== false,
        (error) => {
          console.error(error)
          return false
        }
      )
      .then((ok) => {
        work = null
        // More may have been typed meanwhile.
        if (commit === now && (ok || !retry)) commit = null
        if (!commit) drop()
        return ok
      })
    return work
  }
  return {
    keep(next: Commit): void {
      commit = next
      remove ??= addDraft(sessionId, { finish })
    },
    drop,
    finish
  }
}
