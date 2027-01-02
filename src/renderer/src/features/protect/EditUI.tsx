// The Edit task: its toolbar, panel and what it draws over pages.
import { Image, ImagePlus, Link2, PanelTop, PencilLine, Trash2, Type } from 'lucide-react'
import { useEffect, useState, type PointerEvent } from 'react'
import { runBusy } from '../../app/busy'
import { useDraftSlot } from '../../doc/drafts'
import { applyEdit } from '../../doc/edit'
import type { Session } from '../../doc/session'
import { runTask } from '../../edit/client'
import type { EditOp } from '../../edit/types'
import { Button, Checkbox, ColorPicker, IconButton, NumberInput, Select, TextInput, toast } from '../../ui'
import type { PageOverlayProps, PdfRect, ViewRect } from '../overlay'
import { Toolbar, ToolGroup } from '../Toolbar'
import { applyLine, textItems } from './apply'
import { DragSurface } from './drag'
import type { Family, LinkInfo } from './editops'
import { textLines, type TextLine } from './pagetext'
import { asPngOrJpeg } from './picture'
import styles from './protect.module.css'
import { useDialog, useEdit, type EditMode } from './store'

const SWATCHES = ['#000000', '#6B7280', '#C2412D', '#1D4ED8', '#0F766E']

const MODES: { mode: EditMode; label: string; Icon: typeof Type; hint: string }[] = [
  { mode: 'text', label: 'Add text', Icon: Type, hint: 'Type the words here, then click the page where they should start.' },
  { mode: 'line', label: 'Edit text', Icon: PencilLine, hint: 'Click a line of text to change or delete it. Text does not reflow.' },
  { mode: 'image', label: 'Add picture', Icon: ImagePlus, hint: 'Choose a picture, then click or drag on the page.' },
  { mode: 'pictures', label: 'Move or replace pictures', Icon: Image, hint: 'Click a picture. Drag it to move it; drag the dot to resize.' },
  { mode: 'link', label: 'Links', Icon: Link2, hint: 'Drag a box to add a link, or click a link to remove it.' }
]

function run(session: Session, label: string, op: EditOp): void {
  void runBusy(label, (signal, progress) => applyEdit(session.id, op, { signal, progress }))
}

const failed = (error: Error): void => {
  console.error(error)
  toast(error.message, 'error')
}

async function choosePicture(): Promise<{ name: string; bytes: Uint8Array; ratio: number } | null> {
  const [file] = await window.studio.pickFiles('images')
  return file ? { name: file.name, ...(await asPngOrJpeg(file)) } : null
}

const pickToAdd = (): void =>
  void choosePicture()
    .then((image) => image && useEdit.setState({ image }))
    .catch(failed)

function setMode(mode: EditMode): void {
  useEdit.setState({ mode, line: null, picture: null, link: null })
  if (mode === 'image') pickToAdd()
}

export function EditToolbar() {
  const mode = useEdit((s) => s.mode)
  return (
    <Toolbar label="Edit">
      <ToolGroup label="Tools">
        {MODES.map(({ mode: m, label, Icon }) => (
          <IconButton key={m} label={label} icon={<Icon />} pressed={mode === m} onClick={() => setMode(m)} />
        ))}
      </ToolGroup>
      <ToolGroup label="Pages">
        <IconButton label="Header, footer and watermark" icon={<PanelTop />} onClick={() => useDialog.setState({ open: 'stamp' })} />
      </ToolGroup>
    </Toolbar>
  )
}

function FontChoice({ family, bold, italic, set }: { family: Family; bold: boolean; italic: boolean; set(v: object): void }) {
  return (
    <>
      <Select
        label="Font"
        value={family}
        onChange={(v) => set({ family: v })}
        options={[
          { value: 'sans', label: 'Sans (Helvetica)' },
          { value: 'serif', label: 'Serif (Times)' },
          { value: 'mono', label: 'Monospace (Courier)' }
        ]}
      />
      <Checkbox label="Bold" checked={bold} onChange={(v) => set({ bold: v })} />
      <Checkbox label="Italic" checked={italic} onChange={(v) => set({ italic: v })} />
    </>
  )
}

export function EditPanel({ session }: { session: Session }) {
  const state = useEdit()
  const { mode, line, picture, link, image, url } = state
  // Choices made on another document, or before a change, are stale.
  useEffect(() => useEdit.setState({ line: null, picture: null, link: null }), [session.id, session.revision])
  const current = MODES.find((m) => m.mode === mode)!

  const changeLine = async (text: string): Promise<boolean> => {
    if (!line) return false
    const { page, x, y, width, size, family, bold, italic } = line
    const done = await runBusy('Changing the text', async (signal, progress) => {
      await applyLine(session, { page, line: { x, y, width, size }, text, style: { family, bold, italic } }, { signal, progress })
      return true
    })
    return done === true
  }
  // A line retyped and not yet replaced is replaced before the document goes out.
  const draft = useDraftSlot(session.id, { retry: true, onUnmount: false })
  useEffect(() => {
    if (line?.draft && line.draft !== line.text) draft.keep(() => changeLine(line.draft))
    else draft.drop()
  })
  const replacePicture = async (): Promise<void> => {
    const chosen = await choosePicture()
    if (!chosen || !picture) return
    run(session, 'Replacing the picture', { type: 'protect.changeImage', ...picture, action: 'replace', image: chosen.bytes })
  }
  const addLink = (): void => {
    if (!link) return
    const address = url.trim()
    const page = /^#?(\d+)$/.exec(address)
    run(session, 'Adding the link', {
      type: 'protect.addLink',
      page: link.page,
      rect: link.rect,
      ...(page ? { toPage: Number(page[1]) } : { url: /^[a-z]+:/i.test(address) ? address : `https://${address}` })
    })
  }

  return (
    <>
      <section className={styles.section} aria-label={current.label}>
        <h2 className={styles.heading}>{current.label}</h2>
        <p className={styles.hint}>{current.hint}</p>

        {mode === 'text' && (
          <>
            <textarea
              className={styles.area}
              aria-label="Text to add"
              value={state.text}
              onChange={(e) => useEdit.setState({ text: e.target.value })}
            />
            <NumberInput label="Size" value={state.size} onChange={(size) => useEdit.setState({ size })} min={4} max={144} />
            <FontChoice family={state.family} bold={state.bold} italic={state.italic} set={useEdit.setState} />
            <ColorPicker label="Colour" value={state.color} onChange={(color) => useEdit.setState({ color })} swatches={SWATCHES} />
          </>
        )}

        {mode === 'line' && line && (
          <>
            <TextInput label="Line" value={line.draft} onChange={(draft) => useEdit.setState({ line: { ...line, draft } })} />
            <FontChoice
              family={line.family}
              bold={line.bold}
              italic={line.italic}
              set={(v) => useEdit.setState({ line: { ...line, ...v } })}
            />
            <div className={styles.row}>
              <Button label="Replace" variant="primary" disabled={!line.draft || line.draft === line.text} onClick={() => void changeLine(line.draft)} />
              <Button label="Delete line" icon={<Trash2 />} onClick={() => void changeLine('')} />
            </div>
          </>
        )}

        {mode === 'image' && (
          <>
            <div className={styles.stack}>
              <Button label="Choose picture" icon={<ImagePlus />} onClick={pickToAdd} />
            </div>
            {image && <p className={styles.hint}>Ready to place: {image.name}</p>}
          </>
        )}

        {mode === 'pictures' && picture && (
          <div className={styles.stack}>
            <Button label="Replace picture" icon={<ImagePlus />} onClick={() => void replacePicture().catch(failed)} />
            <Button
              label="Delete picture"
              icon={<Trash2 />}
              onClick={() => run(session, 'Deleting the picture', { type: 'protect.changeImage', ...picture, action: 'delete' })}
            />
          </div>
        )}

        {mode === 'link' && link && link.index === undefined && (
          <>
            <TextInput label="Web address, or page number" value={url} onChange={(v) => useEdit.setState({ url: v })} />
            <div className={styles.row}>
              <Button label="Add link" variant="primary" disabled={!url.trim()} onClick={addLink} />
              <Button label="Cancel" variant="ghost" onClick={() => useEdit.setState({ link: null })} />
            </div>
          </>
        )}

        {mode === 'link' && link && link.index !== undefined && (
          <>
            <p className={styles.card} data-selectable>
              {link.target}
            </p>
            <div className={styles.stack}>
              <Button
                label="Remove link"
                icon={<Trash2 />}
                onClick={() => run(session, 'Removing the link', { type: 'protect.removeLink', page: link.page, index: link.index })}
              />
            </div>
          </>
        )}
      </section>

      <section className={styles.section} aria-label="Whole pages">
        <h2 className={styles.heading}>Whole pages</h2>
        <div className={styles.stack}>
          <Button label="Header, footer, watermark" icon={<PanelTop />} onClick={() => useDialog.setState({ open: 'stamp' })} />
        </div>
      </section>
    </>
  )
}

type Line = TextLine & { family: Family; bold: boolean; italic: boolean }

async function readLines(session: Session, number: number): Promise<Line[]> {
  const page = await session.doc.getPage(number)
  const styleOf = (await page.getTextContent()).styles
  return textLines(await textItems(page)).map((line) => {
    const font = line.fontName ?? ''
    // The font's real name says more than the generic family, once it is loaded.
    const real = page.commonObjs.has(font) ? String((page.commonObjs.get(font) as { name?: string })?.name ?? '') : ''
    const generic = styleOf[font]?.fontFamily ?? ''
    const family: Family =
      /courier|mono/i.test(real + generic) ? 'mono' : /times|roman|georgia/i.test(real) || generic === 'serif' ? 'serif' : 'sans'
    return { ...line, family, bold: /bold|black|heavy/i.test(real), italic: /italic|oblique/i.test(real) }
  })
}

// What a page has for the chosen tool to act on.
function useOnPage<T>(session: Session, wanted: boolean, read: () => Promise<T[]>): T[] {
  const [items, setItems] = useState<T[]>([])
  useEffect(() => {
    let left = false
    setItems([])
    if (wanted) {
      read()
        .then((found) => !left && setItems(found))
        .catch((error) => !left && console.error(error))
    }
    return () => void (left = true)
    // `read` is new on every draw; the document and the tool say when to read.
  }, [session.id, session.revision, wanted])
  return items
}

// A picture's box, dragged to move it or by its corner to resize it.
function PictureBox({
  view,
  chosen,
  label,
  onChoose,
  onMoved
}: {
  view: ViewRect
  chosen: boolean
  label: string
  onChoose(): void
  onMoved(rect: ViewRect): void
}) {
  const [drag, setDrag] = useState<{ x: number; y: number; resize: boolean; dx: number; dy: number } | null>(null)
  const now = (): ViewRect => {
    if (!drag) return view
    if (!drag.resize) return { ...view, left: view.left + drag.dx, top: view.top + drag.dy }
    // The corner keeps the picture's shape.
    const width = Math.max(12, view.width + drag.dx)
    return { ...view, width, height: (width * view.height) / view.width }
  }
  const start = (event: PointerEvent, resize: boolean): void => {
    event.stopPropagation()
    onChoose()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ x: event.clientX, y: event.clientY, resize, dx: 0, dy: 0 })
  }
  const move = (event: PointerEvent): void => {
    event.stopPropagation()
    if (drag) setDrag({ ...drag, dx: event.clientX - drag.x, dy: event.clientY - drag.y })
  }
  const end = (event: PointerEvent): void => {
    event.stopPropagation()
    if (!drag) return
    setDrag(null)
    if (Math.hypot(drag.dx, drag.dy) > 3) onMoved(now())
  }
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={chosen}
      className={`${styles.box} ${styles.hit} ${chosen ? styles.chosen : ''}`}
      style={now()}
      onPointerDown={(e) => start(e, false)}
      onPointerMove={move}
      onPointerUp={end}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onChoose())}
    >
      {chosen && (
        <div className={styles.handle} data-handle onPointerDown={(e) => start(e, true)} onPointerMove={move} onPointerUp={end} />
      )}
    </div>
  )
}

export function EditOverlay({ session, page, scale, toPdf, toPdfRect, toViewRect }: PageOverlayProps) {
  const { mode, line, picture, link } = useEdit()
  const args = { bytes: session.bytes, password: session.password, page }
  const lines = useOnPage(session, mode === 'line', () => readLines(session, page))
  const pictures = useOnPage(session, mode === 'pictures', () => runTask<PdfRect[]>('protect.images', args))
  const links = useOnPage(session, mode === 'link', () => runTask<LinkInfo[]>('protect.links', args))

  if (mode === 'text') {
    return (
      <DragSurface
        label={`Add text to page ${page}`}
        onClick={(left, top) => {
          const { text, size, color, family, bold, italic } = useEdit.getState()
          if (!text.trim()) return toast('Type the text in the panel first.')
          const [x, y] = toPdf(left, top)
          run(session, 'Adding text', { type: 'protect.addText', page, x, y, text, style: { size, color, family, bold, italic } })
        }}
      />
    )
  }
  if (mode === 'image') {
    const place = (box: ViewRect): void => {
      const { image } = useEdit.getState()
      if (!image) return toast('Choose a picture first.')
      // The box is filled as far as the picture's own shape allows.
      const width = Math.min(box.width, box.height * image.ratio)
      const rect = toPdfRect({ left: box.left, top: box.top, width, height: width / image.ratio })
      useEdit.setState({ image: null })
      run(session, 'Adding the picture', { type: 'protect.addImage', page, rect, image: image.bytes })
    }
    return (
      <DragSurface
        label={`Add a picture to page ${page}`}
        onBox={place}
        onClick={(left, top) => place({ left, top, width: 200 * scale, height: 200 * scale })}
      />
    )
  }
  if (mode === 'line') {
    return lines.map((l, i) => {
      const chosen = line?.page === page && line.x === l.x && line.y === l.y
      return (
        <button
          key={i}
          type="button"
          aria-label={`Edit line: ${l.text}`}
          aria-pressed={chosen}
          className={`${styles.box} ${styles.hit} ${chosen ? '' : styles.quiet}`}
          style={toViewRect({ x: l.x, y: l.y - l.size * 0.25, w: l.width, h: l.size * 1.2 })}
          onClick={() => useEdit.setState({ line: { ...l, page, draft: l.text } })}
        />
      )
    })
  }
  if (mode === 'pictures') {
    return pictures.map((rect, index) => (
      <PictureBox
        key={`${session.revision}-${index}`}
        label={`Picture ${index + 1} on page ${page}`}
        view={toViewRect(rect)}
        chosen={picture?.page === page && picture.index === index}
        onChoose={() => useEdit.setState({ picture: { page, index } })}
        onMoved={(view) =>
          run(session, 'Moving the picture', { type: 'protect.changeImage', page, index, action: 'move', rect: toPdfRect(view) })
        }
      />
    ))
  }
  return (
    <DragSurface label={`Add a link on page ${page}`} onBox={(box) => useEdit.setState({ link: { page, rect: toPdfRect(box) }, url: '' })}>
      {links.map((found, index) => (
        <button
          key={index}
          type="button"
          aria-label={`Link: ${found.target}`}
          className={`${styles.box} ${styles.hit}`}
          style={toViewRect(found.rect)}
          onClick={() => useEdit.setState({ link: { page, rect: found.rect, index, target: found.target } })}
        />
      ))}
      {link?.page === page && link.index === undefined && <div className={styles.box} style={toViewRect(link.rect)} />}
    </DragSurface>
  )
}
