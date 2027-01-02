// The Fill & sign task: its toolbar and panel, and finding a form's fields.
import {
  Calendar,
  Check,
  Dot,
  MousePointer2,
  Plus,
  Signature,
  SquarePlus,
  Trash2,
  Type,
  X,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { SavedSignature, SignatureKind } from '../../../../shared/features/annotate'
import { runBusy } from '../../app/busy'
import { useSessions, type Session } from '../../doc/session'
import { Button, ColorPicker, DatePicker, IconButton, NumberInput, RadioGroup, TextInput, toast } from '../../ui'
import { Toolbar, ToolGroup } from '../Toolbar'
import { change } from './actions'
import styles from './annotate.module.css'
import { CopyToPages } from './CommentUi'
import { findBlanks } from './detect'
import { asTurn } from './geometry'
import { commentsOn, widgetsOn } from './list'
import type { NewField } from './model'
import { chosen, loadSignatures, useAnnot, type FillTool } from './state'

const GROUPS: [string, [FillTool, string, LucideIcon][]][] = [
  ['Fill', [['select', 'Fill fields and move items', MousePointer2]]],
  [
    'Write',
    [
      ['text', 'Type text', Type],
      ['tick', 'Tick', Check],
      ['cross', 'Cross', X],
      ['dot', 'Dot', Dot],
      ['date', 'Date', Calendar]
    ]
  ],
  [
    'Sign',
    [
      ['sign', 'Place signature', Signature],
      ['initials', 'Place initials', InitialsIcon as unknown as LucideIcon]
    ]
  ],
  ['Form', [['field', 'Add a field', SquarePlus]]]
]

function InitialsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 5v14M9 19l4-14 4 14M10.5 14h5M20 19h.01" />
    </svg>
  )
}

export function chooseFillTool(tool: FillTool): void {
  const kind = tool === 'sign' ? 'signature' : tool === 'initials' ? 'initials' : null
  useAnnot.setState({ fillTool: tool, selected: null })
  // Nothing to place yet: make one first.
  if (kind) {
    void loadSignatures()
      .catch(console.error)
      .then(() => !chosen(kind) && useAnnot.setState({ creating: kind }))
  }
}

export function FillToolbar() {
  const tool = useAnnot((s) => s.fillTool)
  return (
    <Toolbar label="Fill and sign">
      {GROUPS.map(([group, tools]) => (
        <ToolGroup key={group} label={group}>
          {tools.map(([id, label, Icon]) => (
            <IconButton key={id} label={label} icon={<Icon />} pressed={tool === id} onClick={() => chooseFillTool(id)} />
          ))}
        </ToolGroup>
      ))}
    </Toolbar>
  )
}

// Pixels to the point when looking for blanks.
const LOOK = 1.5

async function findFields(session: Session, pages: number[]): Promise<void> {
  const found = await runBusy('Finding fields', async (signal, progress) => {
    const fields: NewField[] = []
    for (const [done, number] of pages.entries()) {
      signal.throwIfAborted()
      progress(done, pages.length)
      const page = await session.doc.getPage(number)
      const viewport = page.getViewport({ scale: LOOK })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      await page.render({ canvas, viewport }).promise
      const image = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height)
      const have = await widgetsOn(session.doc, number)
      for (const blank of findBlanks(image, LOOK)) {
        const [ax, ay] = viewport.convertToPdfPoint(blank.left, blank.top) as [number, number]
        const [bx, by] = viewport.convertToPdfPoint(blank.left + blank.width, blank.top + blank.height) as [number, number]
        const rect = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }
        // Already a field there.
        const taken = have.some(
          (w) =>
            rect.x < w.rect.x + w.rect.w && w.rect.x < rect.x + rect.w &&
            rect.y < w.rect.y + w.rect.h && w.rect.y < rect.y + rect.h
        )
        if (!taken) fields.push({ page: number, rect, type: blank.type, turn: asTurn(page.rotate) })
      }
      canvas.width = canvas.height = 0
    }
    return fields
  })
  if (!found) return
  if (!found.length) return toast('No blank lines or boxes were found.')
  useAnnot.setState({ found: { sessionId: session.id, revision: session.revision, fields: found }, fillTool: 'select' })
}

const INKS = ['#111111', '#1D4ED8', '#0B2E6F']

function Picture({ png }: { png: Uint8Array }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' })), [png])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <img src={url} alt="" />
}

function Signatures({ kind, title }: { kind: SignatureKind; title: string }) {
  const all = useAnnot((s) => s.signatures)
  // Subscribed, so the choice is shown as it changes.
  useAnnot((s) => (kind === 'signature' ? s.signatureId : s.initialsId))
  const mine = all.filter((s) => s.kind === kind)
  const current = chosen(kind)

  const pick = (signature: SavedSignature): void => {
    useAnnot.setState(kind === 'signature' ? { signatureId: signature.id, fillTool: 'sign' } : { initialsId: signature.id, fillTool: 'initials' })
  }
  const drop = async (id: string): Promise<void> => {
    if (!id.startsWith('unsaved-')) await window.studio.annotate.removeSignature(id)
    useAnnot.setState(({ signatures }) => ({ signatures: signatures.filter((s) => s.id !== id) }))
  }

  return (
    <>
      <h2 className={styles.heading}>{title}</h2>
      <ul className={styles.list} aria-label={title}>
        {mine.map((signature, i) => (
          <li key={signature.id} className={styles.cardHead}>
            <button
              type="button"
              className={styles.signature}
              aria-pressed={current?.id === signature.id}
              aria-label={`Use ${signature.name || `${kind} ${i + 1}`}`}
              onClick={() => pick(signature)}
            >
              <Picture png={signature.png} />
            </button>
            <IconButton
              label={`Remove ${signature.name || `${kind} ${i + 1}`}`}
              icon={<Trash2 />}
              onClick={() => void drop(signature.id).catch((error) => toast((error as Error).message, 'error'))}
            />
          </li>
        ))}
      </ul>
      <Button
        label={kind === 'signature' ? 'New signature' : 'New initials'}
        icon={<Plus />}
        onClick={() => useAnnot.setState({ creating: kind })}
      />
    </>
  )
}

const HINTS: Record<FillTool, string> = {
  select: 'Type into the fields on the page, or click something you added to move it.',
  text: 'Click where the text should start.',
  tick: 'Click to place a tick.',
  cross: 'Click to place a cross.',
  dot: 'Click to place a dot.',
  date: 'Click to place the date.',
  sign: 'Click where the signature goes.',
  initials: 'Click where the initials go.',
  field: 'Drag out the new field.'
}

export function FillPanel({ session }: { session: Session }) {
  const { fillTool: tool, inkColor, textSize, date, placeOn, range, fieldType, found, selected } = useAnnot()
  const [items, setItems] = useState<{ id: string; page: number; subtype: string }[]>([])

  useEffect(() => {
    void loadSignatures().catch((error) => toast((error as Error).message, 'error'))
  }, [])

  // Only the selected item's page needs reading, to know what it is.
  useEffect(() => {
    if (!selected || selected.sessionId !== session.id || selected.page > session.doc.numPages) return setItems([])
    let left = false
    void commentsOn(session.doc, selected.page)
      .then((all) => !left && setItems(all))
      .catch(console.error)
    return () => void (left = true)
  }, [session.doc, session.id, selected])

  const item = items.find((a) => a.id === selected?.id && (a.subtype === 'Stamp' || a.subtype === 'FreeText'))
  const waiting = found?.sessionId === session.id && found.revision === session.revision ? found.fields : []
  const places = tool !== 'select' && tool !== 'field'

  const create = (): void => {
    useAnnot.setState({ found: null })
    void change(session, 'Creating fields', { type: 'annotate.addFields', fields: waiting })
  }

  return (
    <div className={styles.stack}>
      <p className={styles.hint}>{HINTS[tool]}</p>
      {places && (
        <>
          <ColorPicker label="Ink" value={inkColor} swatches={INKS} onChange={(inkColor) => useAnnot.setState({ inkColor })} />
          {tool !== 'sign' && tool !== 'initials' && (
            <NumberInput label="Text size" min={6} max={72} value={textSize} onChange={(textSize) => useAnnot.setState({ textSize })} />
          )}
          {tool === 'date' && (
            <DatePicker label="Date" value={date} onChange={(next) => useAnnot.setState({ date: next ?? new Date() })} />
          )}
          <RadioGroup
            label="Put it on"
            value={placeOn}
            options={[
              { value: 'this', label: 'This page' },
              { value: 'all', label: 'All pages' },
              { value: 'range', label: 'These pages' }
            ]}
            onChange={(next) => useAnnot.setState({ placeOn: next as typeof placeOn })}
          />
          {placeOn === 'range' && (
            <TextInput label="Pages, such as 1-3, 5" value={range} onChange={(range) => useAnnot.setState({ range })} />
          )}
        </>
      )}
      {tool === 'field' && (
        <RadioGroup
          label="New field"
          value={fieldType}
          options={[
            { value: 'text', label: 'Text field' },
            { value: 'checkbox', label: 'Tick box' }
          ]}
          onChange={(next) => useAnnot.setState({ fieldType: next as NewField['type'] })}
        />
      )}
      {item && <CopyToPages key={item.id} session={session} item={item} />}

      <Signatures kind="signature" title="Signatures" />
      <Signatures kind="initials" title="Initials" />

      <h2 className={styles.heading}>Form fields</h2>
      {waiting.length > 0 ? (
        <>
          <p className={styles.hint}>
            {waiting.length} found. Remove any that are wrong on the page, then create them.
          </p>
          <Button variant="primary" label={waiting.length === 1 ? 'Create 1 field' : `Create ${waiting.length} fields`} onClick={create} />
          <Button label="Discard" onClick={() => useAnnot.setState({ found: null })} />
        </>
      ) : (
        <>
          <p className={styles.hint}>Turn blank lines and boxes into fields you can type in.</p>
          <Button
            label="Find fields on this page"
            onClick={() => {
              const page = useSessions.getState().sessions.find((s) => s.id === session.id)?.page ?? 1
              void findFields(session, [page])
            }}
          />
          <Button
            label="Find fields on all pages"
            onClick={() => void findFields(session, Array.from({ length: session.doc.numPages }, (_, i) => i + 1))}
          />
        </>
      )}

      <h2 className={styles.heading}>Finish</h2>
      <p className={styles.hint}>Make signatures and added text part of the page, so they cannot be moved.</p>
      <Button label="Make permanent" onClick={() => void change(session, 'Finishing', { type: 'annotate.flatten' })} />
    </div>
  )
}
