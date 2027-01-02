import { ChevronLeft, ChevronRight, Expand, Minus, MoveHorizontal, Plus, Scan } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSessions, type Session } from '../doc/session'
import { Button, DropdownMenu, IconButton, type MenuItem } from '../ui'
import field from '../ui/Field.module.css'
import { useDraft } from '../ui/useDraft'
import styles from './PageBar.module.css'
import { scrollToPage, stepPage, stepZoom, useView } from './state'
import { ZOOM_STOPS } from './zoom'

const PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 4]

function PageBox({ session }: { session: Session }) {
  const draft = useDraft(String(session.page), (text) => {
    // Anything that is not a number leaves the page as it was; a number past
    // either end goes to that end.
    const typed = text.trim() ? Number(text) : NaN
    if (Number.isFinite(typed)) scrollToPage(session.id, typed)
  })
  return (
    <div className={`${field.box} ${styles.box}`}>
      <input
        type="text"
        inputMode="numeric"
        aria-label="Page number"
        className={`${field.input} ${styles.input}`}
        onFocus={(e) => e.target.select()}
        {...draft.inputProps}
      />
    </div>
  )
}

export function PageBar({ session, start, end }: { session: Session; start: ReactNode; end: ReactNode }) {
  const { id, page, doc, reader } = session
  const update = useSessions((s) => s.update)
  const zoom = useView((s) => s.zoom[id]) ?? 1
  const percent = Math.round(zoom * 100)
  const fit = (zoom: 'fit-width' | 'fit-page') => update(id, { zoom })
  const first = session.layout === 'two' && !reader ? page - ((page - 1) % 2) : page
  const last = session.layout === 'two' && !reader ? first + 1 : page

  const zooms: MenuItem[] = [
    ...PRESETS.map((zoom) => ({ id: String(zoom), label: `${zoom * 100}%`, run: () => update(id, { zoom }) })),
    'separator',
    { id: 'width', label: 'Fit width', disabled: reader, run: () => fit('fit-width') },
    { id: 'page', label: 'Fit page', disabled: reader, run: () => fit('fit-page') }
  ]

  return (
    <footer className={styles.bar}>
      {start}
      <div className={styles.middle}>
        <div className={styles.group}>
          <IconButton label="Previous page" icon={<ChevronLeft />} disabled={first <= 1} onClick={() => stepPage(id, -1)} />
          <PageBox session={session} />
          <span className={styles.count} aria-hidden="true">
            of {doc.numPages}
          </span>
          <span className={styles.spoken} role="status">
            Page {page} of {doc.numPages}
          </span>
          <IconButton label="Next page" icon={<ChevronRight />} disabled={last >= doc.numPages} onClick={() => stepPage(id, 1)} />
        </div>
        <div className={styles.group}>
          <IconButton label="Zoom out" icon={<Minus />} disabled={zoom <= ZOOM_STOPS[0]} onClick={() => stepZoom(id, -1)} />
          <DropdownMenu
            trigger={
              <Button label={`${percent}%`} variant="ghost" aria-label={`Zoom level ${percent}%`} className={styles.zoom} />
            }
            items={zooms}
          />
          <IconButton
            label="Zoom in"
            icon={<Plus />}
            disabled={zoom >= ZOOM_STOPS[ZOOM_STOPS.length - 1]}
            onClick={() => stepZoom(id, 1)}
          />
          <IconButton
            className={styles.fit}
            label="Fit width"
            icon={<MoveHorizontal />}
            pressed={!reader && session.zoom === 'fit-width'}
            disabled={reader}
            onClick={() => fit('fit-width')}
          />
          <IconButton
            className={styles.fit}
            label="Fit page"
            icon={<Scan />}
            pressed={!reader && session.zoom === 'fit-page'}
            disabled={reader}
            onClick={() => fit('fit-page')}
          />
          <IconButton label="Full screen" title="Full screen (F11)" icon={<Expand />} onClick={() => void window.studio.toggleFullScreen()} />
        </div>
      </div>
      {end}
    </footer>
  )
}
