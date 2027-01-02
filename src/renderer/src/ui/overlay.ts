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
// this remembers what was focused before they opened. It reads during render:
// any later, a child with autoFocus has already taken focus.
export function useReturnFocus(open: boolean, afterReturn?: () => void) {
  const previous = useRef<Element>(null)
  const wasOpen = useRef(false)
  if (open && !wasOpen.current) previous.current = document.activeElement
  wasOpen.current = open
  return {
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
