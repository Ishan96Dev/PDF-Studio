import { Copy, FileText, FolderOpen, MoreHorizontal, Printer, Trash2, ZoomIn, ZoomOut } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { applyAppearance } from '../theme/theme'
import type { Appearance } from '../../../shared/api'
import {
  Button,
  Checkbox,
  ColorPicker,
  CommandPalette,
  ContextMenu,
  DatePicker,
  Dialog,
  DropdownMenu,
  IconButton,
  NumberInput,
  ProgressBar,
  RadioGroup,
  SearchBox,
  Select,
  Slider,
  Tabs,
  TextInput,
  toast,
  Toggle,
  Tooltip,
  type Command,
  type MenuItem
} from '../ui'
import styles from './Gallery.module.css'

const say = (what: string) => () => toast(what)

const menu: MenuItem[] = [
  { id: 'open', label: 'Open', icon: <FolderOpen />, shortcut: 'Ctrl+O', run: say('Open') },
  { id: 'copy', label: 'Copy', icon: <Copy />, shortcut: 'Ctrl+C', run: say('Copy') },
  { id: 'print', label: 'Print', icon: <Printer />, shortcut: 'Ctrl+P', disabled: true, run: say('Print') },
  'separator',
  { id: 'delete', label: 'Delete page', icon: <Trash2 />, run: say('Delete page') }
]

const commands: Command[] = [
  { id: 'open', title: 'Open file', run: say('Open file') },
  { id: 'thumbs', title: 'Show thumbnails', keywords: ['pages'], run: say('Show thumbnails') },
  { id: 'marks', title: 'Show bookmarks', keywords: ['outline'], run: say('Show bookmarks') },
  { id: 'zoom', title: 'Zoom in', run: say('Zoom in') },
  { id: 'rotate', title: 'Rotate view', run: say('Rotate view') }
]

const names = (values: string[]) => values.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.card}>
      <h2 className={styles.heading}>{title}</h2>
      {children}
    </section>
  )
}

// Every control on one page, for checking looks by eye. Development builds only.
export function Gallery() {
  const [look, setLook] = useState<Appearance>(() => {
    const set = document.documentElement.dataset
    return {
      mode: set.theme === 'dark' ? 'dark' : 'light',
      accent: (set.accent ?? 'coral') as Appearance['accent'],
      density: set.density === 'compact' ? 'compact' : 'comfortable',
      background: (set.bg ?? 'plain') as Appearance['background']
    }
  })
  // Previews only; nothing is saved.
  const preview = (change: Partial<Appearance>): void => {
    const next = { ...look, ...change }
    setLook(next)
    applyAppearance(next, false)
  }

  const [text, setText] = useState('Quarterly report')
  const [search, setSearch] = useState('invoice')
  const [copies, setCopies] = useState(2)
  const [checked, setChecked] = useState(true)
  const [on, setOn] = useState(true)
  const [layout, setLayout] = useState('single')
  const [opacity, setOpacity] = useState(60)
  const [ink, setInk] = useState('#C2412D')
  const [paper, setPaper] = useState('a4')
  const [date, setDate] = useState<Date | null>(null)
  const [tab, setTab] = useState('pages')
  const [dialog, setDialog] = useState(false)
  const [palette, setPalette] = useState(false)

  return (
    <div className={styles.gallery}>
      <header className={styles.toolbar}>
        <Select label="Theme" value={look.mode} onChange={(mode) => preview({ mode: mode as Appearance['mode'] })} options={names(['light', 'dark'])} />
        <Select label="Accent" value={look.accent} onChange={(accent) => preview({ accent: accent as Appearance['accent'] })} options={names(['coral', 'teal', 'violet', 'amber'])} />
        <Select label="Density" value={look.density} onChange={(density) => preview({ density: density as Appearance['density'] })} options={names(['comfortable', 'compact'])} />
      </header>

      <div className={styles.grid}>
        <Card title="Buttons">
          <div className={styles.row}>
            <Button label="Primary" variant="primary" onClick={say('Primary')} />
            <Button label="Secondary" icon={<FileText />} onClick={say('Secondary')} />
            <Button label="Ghost" variant="ghost" onClick={say('Ghost')} />
            <Button label="Disabled" onClick={say('Disabled')} disabled />
          </div>
          <div className={styles.row}>
            <Tooltip label="Zoom out" shortcut="Ctrl+-">
              <IconButton label="Zoom out" icon={<ZoomOut />} onClick={say('Zoom out')} />
            </Tooltip>
            <Tooltip label="Zoom in" shortcut="Ctrl++">
              <IconButton label="Zoom in" icon={<ZoomIn />} onClick={say('Zoom in')} />
            </Tooltip>
            <IconButton label="Thumbnails" icon={<FileText />} pressed={on} onClick={() => setOn(!on)} />
          </div>
        </Card>

        <Card title="Text fields">
          <TextInput label="Title" value={text} onChange={setText} />
          <TextInput label="Name" value="" onChange={() => {}} error="Name is required" />
          <SearchBox label="Search document" value={search} onChange={setSearch} />
          <NumberInput label="Copies" value={copies} onChange={setCopies} min={1} max={99} />
        </Card>

        <Card title="Dropdowns and dates">
          <Select
            label="Paper size"
            value={paper}
            onChange={setPaper}
            options={[
              { value: 'a4', label: 'A4' },
              { value: 'a5', label: 'A5' },
              { value: 'letter', label: 'Letter' },
              { value: 'legal', label: 'Legal' }
            ]}
          />
          <DatePicker label="Signing date" value={date} onChange={setDate} />
          <DatePicker label="Expiry date" value={new Date(2027, 2, 31)} onChange={() => {}} disabled />
        </Card>

        <Card title="Menus and overlays">
          <div className={styles.row}>
            <DropdownMenu trigger={<Button label="Dropdown menu" icon={<MoreHorizontal />} />} items={menu} />
            <ContextMenu trigger={<Button label="Right-click here" />} items={menu} />
          </div>
          <div className={styles.row}>
            <Button label="Open dialog" onClick={() => setDialog(true)} />
            <Button label="Command palette" onClick={() => setPalette(true)} />
          </div>
          <div className={styles.row}>
            <Button label="Info toast" onClick={() => toast('Document opened')} />
            <Button label="Success toast" onClick={() => toast('Saved to Documents', 'success')} />
            <Button label="Error toast" onClick={() => toast('This file is not a PDF', 'error')} />
          </div>
        </Card>

        <Card title="Choices">
          <div>
            <Checkbox label="Match case" checked={checked} onChange={setChecked} />
            <Toggle label="Show rulers" checked={on} onChange={setOn} />
          </div>
          <RadioGroup
            label="Page layout"
            value={layout}
            onChange={setLayout}
            options={[
              { value: 'single', label: 'Single page' },
              { value: 'two', label: 'Two pages' }
            ]}
          />
        </Card>

        <Card title="Sliders and colour">
          <Slider label="Opacity" value={opacity} onChange={setOpacity} min={0} max={100} />
          <ColorPicker label="Ink" value={ink} onChange={setInk} swatches={['#C2412D', '#0F766E', '#6D4BC4', '#96580A', '#000000', '#FFFFFF']} />
        </Card>

        <Card title="Tabs">
          <Tabs
            label="Side panel"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'pages', label: 'Pages', content: 'Page thumbnails appear here.' },
              { value: 'marks', label: 'Bookmarks', content: 'The document outline appears here.' },
              { value: 'layers', label: 'Layers', content: 'Optional content layers appear here.' }
            ]}
          />
        </Card>

        <Card title="Progress">
          <ProgressBar label="Saving" value={opacity} />
          <ProgressBar label="Loading" />
        </Card>
      </div>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Delete page?"
        actions={
          <>
            <Button label="Cancel" variant="ghost" onClick={() => setDialog(false)} />
            <Button label="Delete" variant="primary" onClick={() => setDialog(false)} />
          </>
        }
      >
        Page 3 will be removed from this document. The original file stays unchanged until you save.
      </Dialog>
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
    </div>
  )
}
