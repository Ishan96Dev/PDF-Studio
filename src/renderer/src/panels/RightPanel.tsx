import { FolderOpen, Palette, X } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { requestClose } from '../app/closing'
import { openFiles, showAppearance } from '../app/commands'
import { useSessions, type Session } from '../doc/session'
import { registry } from '../features/registry'
import { TASKS } from '../features/tasks'
import { Find } from '../read/Find'
import { Properties } from '../read/Properties'
import { Button } from '../ui'
import { usePanelChoice, type RightTab } from './choice'
import styles from './RightPanel.module.css'

const KEYS = [
  ['Open file', 'Ctrl+O'],
  ['Close document', 'Ctrl+W'],
  ['Save', 'Ctrl+S'],
  ['Save as', 'Ctrl+Shift+S'],
  ['Undo', 'Ctrl+Z'],
  ['Redo', 'Ctrl+Y'],
  ['Find', 'Ctrl+F'],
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
  return (
    <>
      <div className={styles.actions}>
        <Button label="Open file" icon={<FolderOpen />} onClick={openFiles} />
        <Button label="Appearance" icon={<Palette />} onClick={showAppearance} />
        <Button label="Close document" icon={<X />} onClick={() => void requestClose(session.id).catch(console.error)} />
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
    </>
  )
}

const TABS = [
  { value: 'find', label: 'Find', Content: Find },
  { value: 'properties', label: 'Properties', Content: Properties },
  { value: 'options', label: 'Options', Content: Options }
]

export function RightPanel({ session }: { session: Session }) {
  const chosen = usePanelChoice((s) => s.tab)
  const task = useSessions((s) => s.task)
  const Panel = registry.tasks.get(task)?.Panel
  // A task's own panel takes the place of Options.
  const tabs = Panel
    ? [{ value: 'task', label: TASKS.find((t) => t.id === task)!.title, Content: Panel }, ...TABS.slice(0, 2)]
    : TABS
  const tab = tabs.some((t) => t.value === chosen) ? chosen : 'properties'
  return (
    <aside className={styles.panel} aria-label="Options">
      <Tabs.Root
        className={styles.root}
        value={tab}
        onValueChange={(next) => usePanelChoice.setState({ tab: next as RightTab, openedByFind: false })}
      >
        <Tabs.List className={styles.tabs} aria-label="Document tools">
          {tabs.map(({ value, label }) => (
            <Tabs.Trigger key={value} value={value} className={styles.tab}>
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.map(({ value, Content }) => (
          <Tabs.Content key={value} value={value} className={styles.content} tabIndex={-1}>
            <Content key={session.revision} session={session} />
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </aside>
  )
}
