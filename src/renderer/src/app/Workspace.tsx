import { PanelLeft, PanelRight, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSessions, type Session } from '../doc/session'
import { registry } from '../features/registry'
import { toggleProperties, usePanelChoice, WIDE } from '../panels/choice'
import { RightPanel } from '../panels/RightPanel'
import { SidePanel } from '../panels/SidePanel'
import { IconButton } from '../ui'
import { LinkDialog } from '../view/LinkDialog'
import { PageBar } from '../view/PageBar'
import { PageView } from '../view/PageView'
import { toggleAsk, useUi } from './commands'
import { Rail } from './Rail'
import { ReadToolbar } from './ReadToolbar'
import styles from './Workspace.module.css'

// Shown or hidden follows the window width until the user says otherwise.
function usePanels() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches)
  const chosen = usePanelChoice()
  useEffect(() => {
    const query = window.matchMedia(WIDE)
    const follow = (): void => {
      setWide(query.matches)
      usePanelChoice.setState({ side: undefined, options: undefined, openedByFind: false })
    }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  const side = chosen.side ?? wide
  const options = chosen.options ?? wide
  const shown = { side, options }
  return {
    ...shown,
    toggle: (panel: keyof typeof shown) => usePanelChoice.setState({ [panel]: !shown[panel], openedByFind: false })
  }
}

// The Ask panel, in the place of the right panel.
function Ask({ session }: { session: Session }) {
  const { Panel } = registry.ask!
  return (
    <aside className={styles.ask} aria-label="Ask">
      <header className={styles.askHeader}>
        <h2>Ask</h2>
        <IconButton label="Close Ask" icon={<X />} onClick={toggleAsk} />
      </header>
      {/* A new document starts a new conversation view. */}
      <div className={styles.askBody}>
        <Panel key={session.id} session={session} />
      </div>
    </aside>
  )
}

// `session` is null only for a task that works with no document.
export function Workspace({ session }: { session: Session | null }) {
  const panels = usePanels()
  const tab = usePanelChoice((s) => s.tab)
  const task = useSessions((s) => s.task)
  const asking = useUi((s) => s.ask)
  const def = registry.tasks.get(task)
  const View = def?.View
  const Toolbar = def?.Toolbar
  const ask = session && registry.ask && asking
  // A task's own panel is read again once the document has changed. The side and
  // right panels stay, and renew what they show themselves, so nothing blinks.
  const version = session && `${session.id}-${session.revision}`
  return (
    <div className={styles.workspace}>
      <Rail />
      {session && !View && panels.side && <SidePanel key={`side-${session.id}`} session={session} />}
      <div className={styles.center}>
        {Toolbar && session ? (
          <Toolbar key={session.id} session={session} />
        ) : (
          session &&
          !View && (
            <ReadToolbar
              session={session}
              properties={panels.options && tab === 'properties'}
              onProperties={toggleProperties}
            />
          )
        )}
        <main
          className={styles.stage}
          {...(session && { role: 'tabpanel', 'aria-labelledby': `tab-${session.id}` })}
        >
          {View ? (
            <View key={`${task}-${session?.id}`} session={session} />
          ) : (
            session && <PageView key={session.id} sessionId={session.id} />
          )}
        </main>
        {session && !View && (
          <PageBar
            session={session}
            start={
              <IconButton
                label="Side panel"
                icon={<PanelLeft />}
                pressed={panels.side}
                onClick={() => panels.toggle('side')}
              />
            }
            end={
              <IconButton
                label="Options"
                icon={<PanelRight />}
                pressed={panels.options}
                onClick={() => panels.toggle('options')}
              />
            }
          />
        )}
      </div>
      {ask ? (
        <Ask session={session} />
      ) : View ? (
        // No page bar to open it with, so a view's panel is always there.
        def?.Panel && session && (
          <aside className={styles.panel} aria-label="Options">
            <def.Panel key={version} session={session} />
          </aside>
        )
      ) : (
        session && panels.options && <RightPanel key={`options-${session.id}`} session={session} />
      )}
      <LinkDialog />
    </div>
  )
}
