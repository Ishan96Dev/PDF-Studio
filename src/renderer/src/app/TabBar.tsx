import { FileText, House, Plus, X } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { useSessions } from '../doc/session'
import { IconButton } from '../ui'
import { openFiles, showDocument, showHome } from './commands'
import styles from './TabBar.module.css'

export function TabBar() {
  const { sessions, activeId, close } = useSessions()

  // Arrows move between tabs, Delete closes, as in any tab list.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, at: number): void => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (event.key === 'Delete') return close(sessions[at].id)
    if (!step) return
    event.preventDefault()
    const next = (at + step + sessions.length) % sessions.length
    showDocument(sessions[next].id)
    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
  }

  // Only one tab takes Tab focus; on Home none is selected, so the first does.
  const focusable = activeId ?? sessions[0]?.id

  return (
    <nav className={styles.bar} aria-label="Documents">
      <IconButton label="Home" icon={<House />} pressed={activeId === null} onClick={showHome} />
      <span className={styles.divider} />
      <div className={styles.tabs} role="tablist" aria-label="Open documents">
        {sessions.map((session, at) => (
          <div
            key={session.id}
            role="presentation"
            className={styles.item}
            data-active={session.id === activeId || undefined}
            onKeyDown={(event) => onKeyDown(event, at)}
            // Middle click closes, as in a browser.
            onAuxClick={(event) => event.button === 1 && close(session.id)}
          >
            <button
              type="button"
              role="tab"
              id={`tab-${session.id}`}
              className={styles.tab}
              aria-selected={session.id === activeId}
              tabIndex={session.id === focusable ? 0 : -1}
              title={session.path}
              onClick={() => showDocument(session.id)}
            >
              <FileText className={styles.icon} aria-hidden="true" />
              <span className={styles.name}>{session.name}</span>
            </button>
            <IconButton
              className={styles.close}
              label={`Close ${session.name}`}
              title="Close (Ctrl+W)"
              icon={<X />}
              onClick={() => close(session.id)}
            />
          </div>
        ))}
      </div>
      <IconButton label="Open file" title="Open file (Ctrl+O)" icon={<Plus />} onClick={openFiles} />
    </nav>
  )
}
