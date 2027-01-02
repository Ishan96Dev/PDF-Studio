// A toolbar like the Read one, for a task's own tools.
import type { KeyboardEvent, ReactNode } from 'react'
import styles from '../app/ReadToolbar.module.css'

// Left and right move along a toolbar.
export function onToolbarKeys(event: KeyboardEvent<HTMLDivElement>): void {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  // A slider or a field keeps its own arrows.
  if (!step || !(event.target instanceof HTMLButtonElement)) return
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const at = buttons.indexOf(event.target)
  event.preventDefault()
  buttons[(at + step + buttons.length) % buttons.length]?.focus()
}

export function Toolbar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.toolbar} role="toolbar" aria-label={label} onKeyDown={onToolbarKeys}>
      {children}
    </div>
  )
}

export function ToolGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {children}
    </div>
  )
}
