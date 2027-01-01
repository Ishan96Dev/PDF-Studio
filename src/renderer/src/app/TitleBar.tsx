import { Palette, Search } from 'lucide-react'
import { IconButton } from '../ui'
import { showAppearance, showPalette } from './commands'

export function TitleBar() {
  return (
    <header className="title-bar">
      <span className="title-mark" aria-hidden="true" />
      <span className="title-name">PDF Studio</span>
      <div className="title-actions">
        <IconButton className="title-button" label="Commands" title="Commands (Ctrl+K)" icon={<Search />} onClick={showPalette} />
        <IconButton className="title-button" label="Appearance" icon={<Palette />} onClick={showAppearance} />
      </div>
    </header>
  )
}
