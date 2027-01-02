import { PanelLeft, PanelRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Session } from '../doc/session'
import { toggleProperties, usePanelChoice, WIDE } from '../panels/choice'
import { RightPanel } from '../panels/RightPanel'
import { SidePanel } from '../panels/SidePanel'
import { IconButton } from '../ui'
import { LinkDialog } from '../view/LinkDialog'
import { PageBar } from '../view/PageBar'
import { PageView } from '../view/PageView'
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

export function Workspace({ session }: { session: Session }) {
  const panels = usePanels()
  const tab = usePanelChoice((s) => s.tab)
  return (
    <div className={styles.workspace}>
      <Rail />
      {panels.side && <SidePanel key={`side-${session.id}`} session={session} />}
      <div className={styles.center}>
        <ReadToolbar
          session={session}
          properties={panels.options && tab === 'properties'}
          onProperties={toggleProperties}
        />
        <main className={styles.stage} role="tabpanel" aria-labelledby={`tab-${session.id}`}>
          <PageView key={session.id} sessionId={session.id} />
        </main>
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
      </div>
      {panels.options && <RightPanel key={`options-${session.id}`} session={session} />}
      <LinkDialog />
    </div>
  )
}
