import { Palette, Redo2, Save, SaveAll, Search, Sparkles, Undo2 } from 'lucide-react'
import { useSessions } from '../doc/session'
import { registry } from '../features/registry'
import { Button, IconButton } from '../ui'
import {
  redoActive,
  saveActive,
  saveActiveAs,
  showAppearance,
  showPalette,
  toggleAsk,
  undoActive,
  useUi
} from './commands'

function DocumentButtons() {
  const session = useSessions((s) => s.sessions.find((x) => x.id === s.activeId))
  const ask = useUi((s) => s.ask)
  if (!session) return null
  const button = 'title-button'
  return (
    <>
      <IconButton className={button} label="Undo" title="Undo (Ctrl+Z)" icon={<Undo2 />} disabled={!session.canUndo} onClick={undoActive} />
      <IconButton className={button} label="Redo" title="Redo (Ctrl+Y)" icon={<Redo2 />} disabled={!session.canRedo} onClick={redoActive} />
      <IconButton className={button} label="Save" title="Save (Ctrl+S)" icon={<Save />} disabled={!session.dirty && !!session.path} onClick={saveActive} />
      <IconButton className={button} label="Save as" title="Save as (Ctrl+Shift+S)" icon={<SaveAll />} onClick={saveActiveAs} />
      {registry.ask && (
        <Button className="title-ask" variant="ghost" label="Ask" icon={<Sparkles />} aria-pressed={ask} onClick={toggleAsk} />
      )}
    </>
  )
}

export function TitleBar() {
  return (
    <header className="title-bar">
      <span className="title-mark" aria-hidden="true" />
      <span className="title-name">PDF Studio</span>
      <div className="title-actions">
        <DocumentButtons />
        <IconButton className="title-button" label="Commands" title="Commands (Ctrl+K)" icon={<Search />} onClick={showPalette} />
        <IconButton className="title-button" label="Appearance" icon={<Palette />} onClick={showAppearance} />
      </div>
    </header>
  )
}
