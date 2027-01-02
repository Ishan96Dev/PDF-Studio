import { FileText, House, Plus, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type WheelEvent } from 'react'
import { useSessions } from '../doc/session'
import { IconButton } from '../ui'
import { requestClose } from './closing'
import { openFiles, showDocument, showHome } from './commands'
import styles from './TabBar.module.css'

export function TabBar() {
  const { sessions, activeId } = useSessions()
  const close = (id: string): void => void requestClose(id).catch(console.error)

  const strip = useRef<HTMLDivElement>(null)

  // With many files the tabs scroll; the active one must not be left outside.
  // A block, not an expression: newer Chromium returns a promise from
  // scrollIntoView, which React would take for a clean-up function.
  const showActive = (): void => {
    strip.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  useLayoutEffect(showActive, [activeId, sessions.length])

  // Also when the window narrows. Watched once, so it never undoes a scroll
  // that follows a change of tab.
  useEffect(() => {
    const resized = new ResizeObserver(showActive)
    resized.observe(strip.current!)
    return () => resized.disconnect()
  }, [])

  // A mouse wheel turns up and down; the tabs run sideways.
  const onWheel = (event: WheelEvent<HTMLDivElement>): void => {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY
  }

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
      {/* As wide as the task rail below, so their centres line up. */}
      <div className={styles.home}>
        <IconButton label="Home" icon={<House />} pressed={activeId === null} onClick={showHome} />
      </div>
      <span className={styles.divider} />
      <div ref={strip} className={styles.tabs} role="tablist" aria-label="Open documents" onWheel={onWheel}>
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
              title={session.path || session.name}
              onClick={() => showDocument(session.id)}
            >
              <FileText className={styles.icon} aria-hidden="true" />
              <span className={styles.name}>{session.name}</span>
              {session.dirty && <span className={styles.dirty} role="img" aria-label="Unsaved changes" />}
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
