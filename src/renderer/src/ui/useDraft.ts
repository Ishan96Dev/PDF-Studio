import { useState, type ChangeEvent, type KeyboardEvent } from 'react'

// Holds what is being typed until it is committed by Enter or by leaving the
// field. commit returns false to keep the typed text on screen.
export function useDraft(shown: string, commit: (text: string) => boolean | void) {
  const [draft, setDraft] = useState<string | null>(null)
  const finish = (): void => {
    if (draft !== null && commit(draft) !== false) setDraft(null)
  }
  return {
    dirty: draft !== null,
    reset: () => setDraft(null),
    inputProps: {
      value: draft ?? shown,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
      onBlur: finish,
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') finish()
        if (e.key === 'Escape' && draft !== null) {
          e.preventDefault()
          e.stopPropagation()
          setDraft(null)
        }
      }
    }
  }
}
