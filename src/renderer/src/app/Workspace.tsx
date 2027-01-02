import { FolderOpen, Palette, PanelLeft, PanelRight, X } from 'lucide-react'
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { useSessions, type Session } from '../doc/session'
import { SidePanel } from '../panels/SidePanel'
import { Button, IconButton } from '../ui'
import { LinkDialog } from '../view/LinkDialog'
import { PageBar } from '../view/PageBar'
import { PageView } from '../view/PageView'
import { openFiles, showAppearance } from './commands'
import { Rail } from './Rail'
import { ReadToolbar } from './ReadToolbar'
import styles from './Workspace.module.css'

// Below this width the side panels start collapsed.
const WIDE = '(min-width: 1200px)'

// What the user chose, kept while moving between tabs.
const useChosen = create<{ side?: boolean; options?: boolean }>(() => ({}))

// Shown or hidden follows the window width until the user says otherwise.
function usePanels() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches)
  const chosen = useChosen()
  useEffect(() => {
    const query = window.matchMedia(WIDE)
    const follow = (): void => {
      setWide(query.matches)
      useChosen.setState({ side: undefined, options: undefined })
    }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  const side = chosen.side ?? wide
  const options = chosen.options ?? wide
  const shown = { side, options }
  return {
    ...shown,
    toggle: (panel: keyof typeof shown) => useChosen.setState({ [panel]: !shown[panel] })
  }
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kilo = bytes / 1024
  return kilo < 1024 ? `${Math.round(kilo)} KB` : `${(kilo / 1024).toFixed(1)} MB`
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Details({ session }: { session: Session }) {
  const [info, setInfo] = useState<{ Title?: string; Author?: string }>({})
  useEffect(() => {
    let left = false
    session.doc
      .getMetadata()
      .then((data) => !left && setInfo(data.info as typeof info))
      // The rest of the panel does not depend on it.
      .catch(() => {})
    return () => void (left = true)
  }, [session.doc])

  return (
    <>
      <h2 className={styles.heading}>Document</h2>
      <dl className={styles.details}>
        <Row label="Name">{session.name}</Row>
        {info.Title && <Row label="Title">{info.Title}</Row>}
        {info.Author && <Row label="Author">{info.Author}</Row>}
        <Row label="Pages">{session.doc.numPages}</Row>
        <Row label="Size">{fileSize(session.size)}</Row>
        {/* A long path wraps between folders, not in the middle of a name. */}
        <Row label="Folder">
          {session.path
            .slice(0, -session.name.length - 1)
            .split('\\')
            .map((part, i) => (
              <Fragment key={i}>
                {i > 0 && '\\'}
                <wbr />
                {part}
              </Fragment>
            ))}
        </Row>
      </dl>
    </>
  )
}

const KEYS = [
  ['Open file', 'Ctrl+O'],
  ['Close document', 'Ctrl+W'],
  ['Zoom in', 'Ctrl++'],
  ['Zoom out', 'Ctrl+-'],
  ['Fit page', 'Ctrl+0'],
  ['Full screen', 'F11'],
  ['Select', 'V'],
  ['Hand', 'H'],
  ['Copy as picture', 'S'],
  ['All commands', 'Ctrl+K']
]

function Options({ session }: { session: Session }) {
  const close = useSessions((s) => s.close)
  return (
    <aside className={styles.panel} aria-label="Options">
      <Details session={session} />
      <h2 className={styles.heading}>Options</h2>
      <div className={styles.actions}>
        <Button label="Open file" icon={<FolderOpen />} onClick={openFiles} />
        <Button label="Appearance" icon={<Palette />} onClick={showAppearance} />
        <Button label="Close document" icon={<X />} onClick={() => close(session.id)} />
      </div>
      <h2 className={styles.heading}>Shortcuts</h2>
      <dl className={styles.keys}>
        {KEYS.map(([what, keys]) => (
          <div key={keys}>
            <dt>{what}</dt>
            <dd>
              <kbd>{keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}

export function Workspace({ session }: { session: Session }) {
  const panels = usePanels()
  return (
    <div className={styles.workspace}>
      <Rail />
      {panels.side && <SidePanel key={`side-${session.id}`} session={session} />}
      <div className={styles.center}>
        <ReadToolbar session={session} />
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
      {panels.options && <Options key={`options-${session.id}`} session={session} />}
      <LinkDialog />
    </div>
  )
}
