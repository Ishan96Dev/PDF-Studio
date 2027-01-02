import { useState, type ChangeEvent, type KeyboardEvent } from 'react'

// Holds what is being typed until it is committed by Enter or by leaving the
// field. commit returns false to keep the typed text on screen, marked rejected
// until it is replaced by an accepted value or dropped.
export function useDraft(shown: string, commit: (text: string) => boolean | void) {
  const [draft, setDraft] = useState<string | null>(null)
  const [rejected, setRejected] = useState(false)
  const reset = (): void => {
    setDraft(null)
    setRejected(false)
  }
  const finish = (): void => {
    if (draft === null) return
    if (commit(draft) === false) setRejected(true)
    else reset()
  }
  return {
    text: draft,
    rejected,
    reset,
    inputProps: {
      value: draft ?? shown,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
      onBlur: finish,
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') finish()
        if (e.key === 'Escape' && draft !== null) {
          e.preventDefault()
          e.stopPropagation()
          reset()
        }
      }
    }
  }
}
