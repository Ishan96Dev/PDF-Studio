import {
  BookOpen,
  File,
  Hand,
  ImageDown,
  Info,
  Moon,
  MousePointer2,
  Printer,
  RotateCw,
  Rows3,
  Ruler,
  TextInitial
} from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { useSessions, type Session } from '../doc/session'
import { IconButton } from '../ui'
import { useView } from '../view/state'
import { showPrint } from './commands'
import styles from './ReadToolbar.module.css'

const LAYOUTS = [
  { layout: 'scroll', label: 'Scroll', icon: <Rows3 /> },
  { layout: 'single', label: 'One page', icon: <File /> },
  { layout: 'two', label: 'Two pages', icon: <BookOpen /> }
] as const

const TOOLS = [
  { tool: 'select', label: 'Select', icon: <MousePointer2 /> },
  { tool: 'hand', label: 'Hand', icon: <Hand /> },
  { tool: 'snapshot', label: 'Copy as picture', icon: <ImageDown /> }
] as const

// Left and right move along a toolbar.
function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!step) return
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const at = buttons.indexOf(event.target as HTMLButtonElement)
  event.preventDefault()
  buttons[(at + step + buttons.length) % buttons.length]?.focus()
}

export function ReadToolbar({
  session,
  properties,
  onProperties
}: {
  session: Session
  // Whether Properties is on screen.
  properties: boolean
  onProperties: () => void
}) {
  const { id, reader } = session
  const update = useSessions((s) => s.update)
  const rulers = useView((s) => s.rulers)
  return (
    <div className={styles.toolbar} role="toolbar" aria-label="View" onKeyDown={onKeyDown}>
      <div className={styles.group} role="group" aria-label="Tool">
        {TOOLS.map(({ tool, label, icon }) => (
          <IconButton
            key={tool}
            label={label}
            icon={icon}
            pressed={!reader && session.tool === tool}
            disabled={reader}
            onClick={() => update(id, { tool })}
          />
        ))}
      </div>
      <div className={styles.group} role="group" aria-label="Page layout">
        {LAYOUTS.map(({ layout, label, icon }) => (
          <IconButton
            key={layout}
            label={label}
            icon={icon}
            pressed={!reader && session.layout === layout}
            disabled={reader}
            onClick={() => update(id, { layout })}
          />
        ))}
      </div>
      <div className={styles.group}>
        <IconButton
          label="Rotate"
          icon={<RotateCw />}
          disabled={reader}
          onClick={() => update(id, { rotation: ((session.rotation + 90) % 360) as Session['rotation'] })}
        />
        <IconButton
          label="Reader view"
          icon={<TextInitial />}
          pressed={reader}
          onClick={() => update(id, { reader: !reader })}
        />
        <IconButton
          label="Night paper"
          icon={<Moon />}
          pressed={session.night}
          onClick={() => update(id, { night: !session.night })}
        />
      </div>
      <div className={styles.group}>
        <IconButton
          label="Rulers"
          icon={<Ruler />}
          pressed={rulers && !reader}
          disabled={reader}
          onClick={() => useView.setState({ rulers: !rulers })}
        />
        <IconButton label="Print" icon={<Printer />} onClick={showPrint} />
        <IconButton label="Properties" icon={<Info />} pressed={properties} onClick={onProperties} />
      </div>
    </div>
  )
}
