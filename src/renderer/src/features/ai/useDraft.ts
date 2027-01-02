// A text box that follows a stored value until it is typed in.
import { useState } from 'react'

export function useDraft(stored: string): { value: string; set(value: string): void } {
  const [draft, set] = useState({ value: stored, from: stored })
  if (draft.from !== stored) set({ value: stored, from: stored })
  return { value: draft.value, set: (value) => set({ value, from: stored }) }
}
