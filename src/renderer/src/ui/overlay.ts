import { useRef } from 'react'

// Gap between an overlay and what opened it: one step of the 4px grid.
export const OVERLAY_OFFSET = 4

// Runs a picked command only once its menu or palette has closed and focus is
// back. A command that opens a dialog then returns focus to the right place.
export function useAfterClose() {
  const pending = useRef<() => void>(undefined)
  return {
    choose: (run: () => void) => {
      pending.current = run
    },
    onCloseAutoFocus: () => {
      const run = pending.current
      pending.current = undefined
      if (run) queueMicrotask(run)
    }
  }
}

// Radix returns focus only to its own Trigger. Controlled dialogs have none, so
// this remembers what was focused when they opened.
export function useReturnFocus(afterReturn?: () => void) {
  const previous = useRef<Element>(null)
  return {
    onOpenAutoFocus: () => {
      previous.current = document.activeElement
    },
    onCloseAutoFocus: (event: Event) => {
      const target = previous.current
      if (target instanceof HTMLElement && target.isConnected) {
        event.preventDefault()
        target.focus()
      }
      afterReturn?.()
    }
  }
}
