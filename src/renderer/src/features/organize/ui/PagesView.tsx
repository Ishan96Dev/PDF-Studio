// The pages of the document as a grid to select, drag and change.
import {
  ArrowLeft,
  ArrowRight,
  Combine,
  CopyPlus,
  Crop,
  Droplet,
  FileOutput,
  FilePlus2,
  Hash,
  Lock,
  RotateCcw,
  RotateCw,
  Scaling,
  Scissors,
  Trash2
} from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { useSessions, type Session } from '../../../doc/session'
import { Button, DropdownMenu, IconButton, Slider, toast } from '../../../ui'
import { PagePicture } from '../../../view/PagePicture'
import { usePageSizes } from '../../../view/usePageSizes'
import { showTask } from '../../show'
import { Toolbar, ToolGroup } from '../../Toolbar'
import { allPages, ask, edit, extractPages } from '../actions'
import { clickSelect, movePages, NOTHING, shiftPages, type Selection } from '../core/order'
import styles from './organize.module.css'

const DRAG = 'application/x-pdfstudio-pages'

export function PagesView({ session }: { session: Session | null }) {
  return session ? <Grid session={session} /> : null
}

function Grid({ session }: { session: Session }) {
  const sizes = usePageSizes(session.doc)
  const count = session.doc.numPages
  const [selection, setSelection] = useState<Selection>(NOTHING)
  const [focus, setFocus] = useState(1)
  const [tile, setTile] = useState(160)
  const [drop, setDrop] = useState<number | null>(null)
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set())
  const list = useRef<HTMLUListElement>(null)
  // Pages that undo or an edit has taken away are no longer selected.
  const chosen = [...selection.pages].filter((p) => p <= count).sort((a, b) => a - b)
  const targets = chosen.length ? chosen : allPages(session)
  const none = chosen.length === 0

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) =>
        setNear((old) => {
          const next = new Set(old)
          for (const entry of entries) {
            const number = Number((entry.target as HTMLElement).dataset.tile)
            if (entry.isIntersecting) next.add(number)
            else next.delete(number)
          }
          return next
        }),
      { root: list.current, rootMargin: '50% 0px' }
    )
    for (const item of list.current!.children) observer.observe(item)
    return () => observer.disconnect()
  }, [count, sizes !== null])

  const tileAt = (number: number): HTMLElement | undefined => list.current?.children[number - 1] as HTMLElement | undefined

  const goTo = (number: number): void => {
    setFocus(number)
    tileAt(number)?.focus()
  }

  async function reorder(order: number[], moved: number[]): Promise<void> {
    if (order.every((page, i) => page === i + 1)) return
    if (!(await edit(session, 'Moving pages', { type: 'organize.reorder', order }))) return
    const now = moved.map((page) => order.indexOf(page) + 1)
    setSelection({ pages: new Set(now), anchor: now[0] ?? null })
    if (now.length) goTo(Math.min(...now))
  }

  const rotate = (by: 90 | 270) => void edit(session, 'Rotating', { type: 'core.rotatePages', pages: chosen, by })

  async function remove(): Promise<void> {
    if (none) return
    if (chosen.length >= count) return toast('A PDF needs at least one page.', 'error')
    if (await edit(session, 'Deleting pages', { type: 'organize.deletePages', pages: chosen })) setSelection(NOTHING)
  }

  async function duplicate(): Promise<void> {
    if (await edit(session, 'Duplicating pages', { type: 'organize.duplicate', pages: chosen })) setSelection(NOTHING)
  }

  // New pages go after the last selected one, or at the end.
  const at = none ? count : chosen[chosen.length - 1]

  async function insertFile(): Promise<void> {
    const [file] = await window.studio.pickFiles('pdf')
    if (!file) return
    if (await edit(session, 'Inserting pages', { type: 'organize.insert', at, source: file.data })) setSelection(NOTHING)
  }

  function onClick(event: MouseEvent, number: number): void {
    setSelection(clickSelect(selection, number, { ctrl: event.ctrlKey, shift: event.shiftKey }))
    setFocus(number)
  }

  function onKeyDown(event: KeyboardEvent): void {
    const items = [...list.current!.children] as HTMLElement[]
    const columns = Math.max(1, items.filter((i) => i.offsetTop === items[0].offsetTop).length)
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, Home: -count, End: count }[event.key]
    const handled = (): void => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (step !== undefined) {
      handled()
      if (event.altKey) {
        const moving = none ? [focus] : chosen
        return void reorder(shiftPages(count, moving, step < 0 ? -1 : 1), moving)
      }
      const next = Math.min(count, Math.max(1, focus + step))
      goTo(next)
      if (!event.ctrlKey) setSelection(clickSelect(selection, next, { shift: event.shiftKey }))
    } else if (event.key === ' ' || event.key === 'Enter') {
      handled()
      setSelection(clickSelect(selection, focus, { ctrl: true }))
    } else if (event.key === 'Delete') {
      handled()
      void remove()
    } else if (event.key.toLowerCase() === 'a' && event.ctrlKey) {
      handled()
      setSelection({ pages: new Set(allPages(session)), anchor: 1 })
    }
  }

  function onDragOver(event: DragEvent, number: number): void {
    if (!event.dataTransfer.types.includes(DRAG)) return
    event.preventDefault()
    const box = event.currentTarget.getBoundingClientRect()
    setDrop(event.clientX < box.left + box.width / 2 ? number : number + 1)
  }

  function onDrop(event: DragEvent): void {
    if (drop === null || !event.dataTransfer.types.includes(DRAG)) return
    event.preventDefault()
    setDrop(null)
    void reorder(movePages(count, chosen, drop), chosen)
  }

  return (
    <div className={styles.view}>
      <Toolbar label="Pages">
        <ToolGroup label="Selected pages">
          <IconButton label="Rotate left" icon={<RotateCcw />} disabled={none} onClick={() => rotate(270)} />
          <IconButton label="Rotate right" icon={<RotateCw />} disabled={none} onClick={() => rotate(90)} />
          <IconButton label="Duplicate" icon={<CopyPlus />} disabled={none} onClick={() => void duplicate()} />
          <IconButton label="Extract to a new file" icon={<FileOutput />} disabled={none} onClick={() => void extractPages(session, chosen)} />
          <IconButton label="Delete" icon={<Trash2 />} disabled={none} onClick={() => void remove()} />
        </ToolGroup>
        <ToolGroup label="Order">
          <IconButton label="Move earlier (Alt+Left)" icon={<ArrowLeft />} disabled={none} onClick={() => void reorder(shiftPages(count, chosen, -1), chosen)} />
          <IconButton label="Move later (Alt+Right)" icon={<ArrowRight />} disabled={none} onClick={() => void reorder(shiftPages(count, chosen, 1), chosen)} />
        </ToolGroup>
        <ToolGroup label="Page shape">
          <DropdownMenu
            trigger={<IconButton label="Insert pages" icon={<FilePlus2 />} />}
            items={[
              { id: 'blank', label: 'Blank page', run: () => ask({ kind: 'insertBlank', sessionId: session.id, pages: [at] }) },
              { id: 'file', label: 'Pages from a PDF', run: () => void insertFile().catch((e) => toast(e.message, 'error')) }
            ]}
          />
          <IconButton label="Crop" icon={<Crop />} onClick={() => ask({ kind: 'crop', sessionId: session.id, pages: targets })} />
          <IconButton label="Resize" icon={<Scaling />} onClick={() => ask({ kind: 'resize', sessionId: session.id, pages: targets })} />
        </ToolGroup>
        <ToolGroup label="Files">
          <IconButton label="Split" icon={<Scissors />} onClick={() => ask({ kind: 'split', sessionId: session.id })} />
          <IconButton label="Merge" icon={<Combine />} onClick={() => ask({ kind: 'merge', sessionId: session.id })} />
        </ToolGroup>
        <ToolGroup label="Stamp and protect">
          <IconButton label="Watermark" icon={<Droplet />} onClick={() => ask({ kind: 'watermark', sessionId: session.id, pages: targets })} />
          <IconButton label="Page numbers" icon={<Hash />} onClick={() => ask({ kind: 'numbers', sessionId: session.id, pages: targets })} />
          <IconButton label="Password" icon={<Lock />} onClick={() => ask({ kind: 'password', sessionId: session.id })} />
        </ToolGroup>
      </Toolbar>

      <ul
        ref={list}
        className={styles.grid}
        role="listbox"
        aria-label="Pages"
        aria-multiselectable="true"
        onKeyDown={onKeyDown}
        onDrop={onDrop}
        onDragEnd={() => setDrop(null)}
        style={{ ['--tile-width' as string]: `${tile}px` }}
      >
        {Array.from({ length: count }, (_, i) => {
          const number = i + 1
          const { w, h } = sizes?.[i] ?? { w: 595, h: 842 }
          const scale = tile / Math.max(w, h)
          return (
            <li
              key={number}
              className={styles.tile}
              role="option"
              aria-label={`Page ${number}`}
              aria-selected={selection.pages.has(number)}
              tabIndex={number === Math.min(focus, count) ? 0 : -1}
              data-tile={number}
              data-drop={drop === number ? 'before' : drop === count + 1 && number === count ? 'after' : undefined}
              draggable
              onClick={(event) => onClick(event, number)}
              onDoubleClick={() => {
                // Read, at that page.
                useSessions.getState().update(session.id, { page: number })
                showTask('read')
              }}
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAG, String(number))
                event.dataTransfer.effectAllowed = 'move'
                if (!selection.pages.has(number)) setSelection(clickSelect(selection, number, {}))
              }}
              onDragOver={(event) => onDragOver(event, number)}
            >
              <span className={styles.frame} style={{ width: w * scale, height: h * scale }}>
                {sizes && near.has(number) && (
                  <PagePicture sessionId={session.id} doc={session.doc} number={number} scale={scale} rotation={0} />
                )}
              </span>
              {number}
            </li>
          )
        })}
      </ul>

      <div className={styles.footer}>
        <span role="status">{none ? `${count} pages` : `${chosen.length} of ${count} selected`}</span>
        <Button
          variant="ghost"
          label={none ? 'Select all' : 'Clear selection'}
          onClick={() => setSelection(none ? { pages: new Set(allPages(session)), anchor: 1 } : NOTHING)}
        />
        <div className={styles.zoom}>
          <Slider label="Thumbnail size" value={tile} onChange={setTile} min={80} max={320} />
        </div>
      </div>
    </div>
  )
}
