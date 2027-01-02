import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import styles from './SidePanel.module.css'

// Names and titles come from the file: kept to one line of sensible length, with
// nothing that could reorder or hide what is read.
export const readable = (text: string, otherwise = 'Untitled'): string =>
  text
    .slice(0, 500)
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
    .trim() || otherwise

// Something read from the document, once. Undefined while it is on its way.
export function useFromDocument<T>(load: () => Promise<T>): { data?: T; failed: boolean } {
  const [state, setState] = useState<{ data?: T; failed: boolean }>({ failed: false })
  useEffect(() => {
    let left = false
    load()
      .then((data) => !left && setState({ data, failed: false }))
      .catch((error) => {
        if (left) return
        console.error(error)
        setState({ failed: true })
      })
    return () => void (left = true)
    // The panel is made anew for each document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return state
}

export function Note({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>
}

const STEPS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -8, PageDown: 8, Home: -Infinity, End: Infinity }

// Moves the focus among the items of a list, marked data-item, with the arrows.
export function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = STEPS[event.key]
  if (step === undefined || event.ctrlKey || event.altKey || event.metaKey) return
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-item]')]
  const at = items.indexOf(event.target as HTMLElement)
  if (at < 0) return
  event.preventDefault()
  items[Math.min(items.length - 1, Math.max(0, at + step))].focus()
}
