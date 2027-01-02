import { Bookmark, Files, Layers as LayersIcon, Paperclip } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { create } from 'zustand'
import type { Session } from '../doc/session'
import { Attachments } from './Attachments'
import { Bookmarks } from './Bookmarks'
import { Layers } from './Layers'
import styles from './SidePanel.module.css'
import { Thumbnails } from './Thumbnails'

// The panel last chosen, kept while moving between documents.
const usePanel = create(() => ({ panel: 'pages' }))

const PANELS = [
  { value: 'pages', label: 'Pages', Icon: Files, Content: Thumbnails },
  { value: 'bookmarks', label: 'Bookmarks', Icon: Bookmark, Content: Bookmarks },
  { value: 'layers', label: 'Layers', Icon: LayersIcon, Content: Layers },
  { value: 'attachments', label: 'Attachments', Icon: Paperclip, Content: Attachments }
]

export function SidePanel({ session }: { session: Session }) {
  const panel = usePanel((s) => s.panel)
  return (
    <aside className={styles.side} aria-label="Side panel">
      <Tabs.Root className={styles.root} value={panel} onValueChange={(next) => usePanel.setState({ panel: next })}>
        <Tabs.List className={styles.tabs} aria-label="Side panels">
          {PANELS.map(({ value, label, Icon }) => (
            <Tabs.Trigger key={value} value={value} className={styles.tab} aria-label={label} title={label}>
              <Icon aria-hidden="true" />
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {PANELS.map(({ value, label, Content }) => (
          <Tabs.Content key={value} value={value} className={styles.panel} tabIndex={-1}>
            <h2 className={styles.heading}>{label}</h2>
            {/* Thumbnails redraw in place; the others read the document once. */}
            <Content key={value === 'pages' ? 'pages' : session.revision} session={session} />
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </aside>
  )
}
