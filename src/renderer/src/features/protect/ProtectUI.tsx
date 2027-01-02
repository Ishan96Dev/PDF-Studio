// The Protect task: its toolbar, panel and what it draws over pages.
import { BadgeCheck, Droplets, FileKey, Grid3x3, Info, KeyRound, LockOpen, PaintBucket, ScanSearch, Square, SquareDashed, TextSelect, Trash2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { runBusy } from '../../app/busy'
import { confirm } from '../../app/confirm'
import type { Session } from '../../doc/session'
import { Button, Checkbox, ColorPicker, IconButton, RadioGroup, Select, TextInput, toast } from '../../ui'
import type { PageOverlayProps } from '../overlay'
import { Toolbar, ToolGroup } from '../Toolbar'
import { applyMarks, findSensitive } from './apply'
import { DragSurface } from './drag'
import styles from './protect.module.css'
import { addMarks, adopt, keyOf, selections, useDialog, useProtect, type MarkKind, type SecurityDialog } from './store'

const KINDS: { value: MarkKind; label: string; tool: string; Icon: typeof KeyRound }[] = [
  { value: 'redact', label: 'Black out', tool: 'Black out tool', Icon: Square },
  { value: 'mask', label: 'Mask with colour', tool: 'Mask tool', Icon: PaintBucket },
  { value: 'blur', label: 'Blur', tool: 'Blur tool', Icon: Droplets },
  { value: 'pixelate', label: 'Pixelate', tool: 'Pixelate tool', Icon: Grid3x3 }
]

const PRESETS = ['', 'REDACTED', 'CONFIDENTIAL', 'PRIVATE', 'HIDDEN']

// The style of the marks already made, changed to the one now chosen.
function restyle(): void {
  const { kind, color, label, strength, pattern, marks } = useProtect.getState()
  useProtect.setState({ marks: marks.map((m) => ({ ...m, kind, color, label, strength, pattern })) })
}

const SWATCHES = ['#1F2937', '#FFFFFF', '#C2412D', '#0F766E', '#FACC15']

const SECURITY: { dialog: SecurityDialog; label: string; Icon: typeof KeyRound }[] = [
  { dialog: 'password', label: 'Password and permissions', Icon: KeyRound },
  { dialog: 'unlock', label: 'Remove password', Icon: LockOpen },
  { dialog: 'metadata', label: 'Remove metadata', Icon: Info },
  { dialog: 'sign', label: 'Sign with certificate', Icon: FileKey },
  { dialog: 'signatures', label: 'Check signatures', Icon: BadgeCheck }
]

const NAMES: Record<string, string> = {
  email: 'Email',
  phone: 'Phone',
  card: 'Card number',
  account: 'Account number',
  id: 'ID number',
  dob: 'Date of birth'
}

function markSelection(session: Session): void {
  adopt(keyOf(session))
  let found = 0
  for (const [page, read] of selections) {
    const rects = read()
    if (rects.length) addMarks(page, rects)
    found += rects.length
  }
  if (found) window.getSelection()?.removeAllRanges()
  else {
    useProtect.setState({ drawing: false })
    toast('Select some text on the page, then choose this again.')
  }
}

async function find(session: Session): Promise<void> {
  const found = await runBusy('Looking for private details', (signal, progress) =>
    findSensitive(session.doc, { signal, progress })
  )
  if (!found) return
  adopt(keyOf(session))
  useProtect.setState({ suggestions: found })
  if (!found.length) toast('Nothing that looks private was found. Check the pages yourself too.')
}

function markSuggestions(): void {
  const { suggestions } = useProtect.getState()
  for (const s of suggestions ?? []) if (s.chosen) addMarks(s.page, s.rects, s.value)
  useProtect.setState({ suggestions: null })
}

async function apply(session: Session): Promise<void> {
  const { marks, others } = useProtect.getState()
  const choice = await confirm({
    title: 'Make these marks permanent?',
    message:
      'Marked pages are rebuilt as pictures, so the hidden content is gone once saved. Bookmarks, links, form fields, comments, attachments and metadata are removed from the file.',
    actions: [
      { id: 'cancel', label: 'Cancel' },
      { id: 'apply', label: 'Apply', primary: true }
    ]
  })
  if (choice !== 'apply') return
  const done = await runBusy('Removing the marked content', async (signal, progress) => {
    await applyMarks(session, marks, others, { signal, progress })
    return true
  })
  if (done) toast('Done. Save the document to keep the change; “Save as” keeps the original.', 'success')
}

export function ProtectToolbar({ session }: { session: Session }) {
  const drawing = useProtect((s) => s.drawing)
  const kind = useProtect((s) => s.kind)
  const count = useProtect((s) => (s.key === keyOf(session) ? s.marks.length : 0))
  return (
    <Toolbar label="Protect">
      <ToolGroup label="Style">
        {KINDS.map(({ value, tool, Icon }) => (
          <IconButton
            key={value}
            label={tool}
            icon={<Icon />}
            pressed={kind === value}
            onClick={() => useProtect.setState({ kind: value, drawing: true })}
          />
        ))}
      </ToolGroup>
      <ToolGroup label="Mark">
        <IconButton label="Mark an area" icon={<SquareDashed />} pressed={drawing} onClick={() => useProtect.setState({ drawing: !drawing })} />
        <IconButton
          label="Mark selected text"
          icon={<TextSelect />}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => markSelection(session)}
        />
        <IconButton label="Find private details" icon={<ScanSearch />} onClick={() => void find(session)} />
        <Button label={count ? `Apply (${count})` : 'Apply'} variant="primary" disabled={!count} onClick={() => void apply(session)} />
      </ToolGroup>
      <ToolGroup label="Security">
        {SECURITY.map(({ dialog, label, Icon }) => (
          <IconButton key={dialog} label={label} icon={<Icon />} onClick={() => useDialog.setState({ open: dialog })} />
        ))}
      </ToolGroup>
    </Toolbar>
  )
}

export function ProtectPanel({ session }: { session: Session }) {
  const { marks, suggestions, kind, color, label, strength, pattern, others } = useProtect()
  const key = keyOf(session)
  useEffect(() => adopt(key), [key])
  const chosen = suggestions?.filter((s) => s.chosen).length ?? 0
  return (
    <>
      <section className={styles.section} aria-label="Hide content">
        <h2 className={styles.heading}>Hide content</h2>
        <RadioGroup label="Style of new marks" value={kind} onChange={(v) => useProtect.setState({ kind: v as MarkKind })} options={KINDS.map(({ value, label }) => ({ value, label }))} />
        {kind === 'mask' && (
          <>
            <ColorPicker label="Colour" value={color} onChange={(c) => useProtect.setState({ color: c })} swatches={SWATCHES} />
            <Select
              label="Pattern"
              value={pattern}
              options={[
                { value: 'solid', label: 'Solid' },
                { value: 'stripes', label: 'Stripes' }
              ]}
              onChange={(v) => useProtect.setState({ pattern: v as 'solid' | 'stripes' })}
            />
            <TextInput label="Label (optional)" value={label} onChange={(v) => useProtect.setState({ label: v })} />
            <div className={styles.chips} role="group" aria-label="Label presets">
              {PRESETS.map((preset) => (
                <button key={preset} type="button" className={styles.chip} aria-pressed={label === preset} onClick={() => useProtect.setState({ label: preset })}>
                  {preset || 'No label'}
                </button>
              ))}
            </div>
          </>
        )}
        {(kind === 'blur' || kind === 'pixelate') && (
          <>
            <Select
              label="Strength"
              value={strength}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'medium', label: 'Medium' },
                { value: 'strong', label: 'Strong' }
              ]}
              onChange={(v) => useProtect.setState({ strength: v as 'light' | 'medium' | 'strong' })}
            />
            <p className={styles.hint}>
              Made from what is there, so a short value might still be guessed. For secrets, use Black out.
            </p>
          </>
        )}
        <p className={styles.hint}>Drag over the page to mark an area, or select text and choose “Mark selected text”.</p>
        <div className={styles.stack}>
          <Button label="Find private details" icon={<ScanSearch />} onClick={() => void find(session)} />
        </div>
      </section>

      {suggestions && suggestions.length > 0 && (
        <section className={styles.section} aria-label="Found">
          <h2 className={styles.heading}>Found: review</h2>
          <p className={styles.hint}>Detection can miss things. Untick what should stay.</p>
          <ul className={styles.list} data-selectable>
            {suggestions.map((s) => (
              <li key={s.id} className={styles.item}>
                <Checkbox
                  label={`${NAMES[s.kind] ?? s.kind}, page ${s.page}: ${s.value}`}
                  checked={s.chosen}
                  onChange={(next) =>
                    useProtect.setState({ suggestions: suggestions.map((x) => (x.id === s.id ? { ...x, chosen: next } : x)) })
                  }
                />
              </li>
            ))}
          </ul>
          <div className={styles.row}>
            <Button label={`Mark ${chosen}`} variant="primary" disabled={!chosen} onClick={markSuggestions} />
            <Button label="Discard" variant="ghost" onClick={() => useProtect.setState({ suggestions: null })} />
          </div>
        </section>
      )}

      {marks.length > 0 && (
        <section className={styles.section} aria-label="Marks">
          <h2 className={styles.heading}>Marks ({marks.length})</h2>
          <ul className={styles.list}>
            {marks.map((mark, i) => (
              <li key={mark.id} className={styles.item}>
                <span>
                  {KINDS.find((k) => k.value === mark.kind)!.label}, page {mark.page}
                  {mark.text ? `: ${mark.text}` : ''}
                </span>
                <IconButton
                  label={`Remove mark ${i + 1}`}
                  icon={<X />}
                  onClick={() => useProtect.setState({ marks: marks.filter((m) => m.id !== mark.id) })}
                />
              </li>
            ))}
          </ul>
          <Button label="Use this style for all marks" variant="ghost" onClick={restyle} />
          <Checkbox label="Also every other copy" checked={others} onChange={(v) => useProtect.setState({ others: v })} />
          <div className={styles.row}>
            <Button label="Apply" variant="primary" onClick={() => void apply(session)} />
            <Button label="Clear" variant="ghost" icon={<Trash2 />} onClick={() => useProtect.setState({ marks: [] })} />
          </div>
        </section>
      )}

      <section className={styles.section} aria-label="Security">
        <h2 className={styles.heading}>Security</h2>
        <div className={styles.stack}>
          {SECURITY.map(({ dialog, label, Icon }) => (
            <Button key={dialog} label={label} icon={<Icon />} onClick={() => useDialog.setState({ open: dialog })} />
          ))}
        </div>
      </section>
    </>
  )
}

export function ProtectOverlay({ session, page, toPdfRect, toViewRect, selectionRects }: PageOverlayProps) {
  const { marks, suggestions, drawing, key } = useProtect()
  const current = key === keyOf(session)
  const read = useRef(selectionRects)
  read.current = selectionRects
  useEffect(() => {
    selections.set(page, () => read.current())
    return () => void selections.delete(page)
  }, [page])

  const shown = (
    <>
      {current &&
        marks
          .filter((m) => m.page === page)
          .map((m) => (
            <div
              key={m.id}
              data-mark={m.kind}
              data-strength={m.strength}
              className={`${styles.box} ${styles[m.kind]} ${m.pattern === 'stripes' && m.kind === 'mask' ? styles.stripes : ''}`}
              // The mask's colour is the user's data, not theme.
              style={{ ...toViewRect(m.rect), ...(m.kind === 'mask' && { backgroundColor: m.color }) }}
            >
              {m.kind === 'mask' && m.label && <span className={styles.tag}>{m.label}</span>}
            </div>
          ))}
      {current &&
        suggestions
          ?.filter((s) => s.page === page && s.chosen)
          .flatMap((s) =>
            s.rects.map((rect, i) => <div key={`${s.id}-${i}`} className={`${styles.box} ${styles.suggested}`} style={toViewRect(rect)} />)
          )}
    </>
  )
  if (!drawing) return shown
  return (
    <DragSurface
      label={`Mark page ${page}`}
      onBox={(rect) => {
        adopt(keyOf(session))
        addMarks(page, [toPdfRect(rect)])
      }}
    >
      {shown}
    </DragSurface>
  )
}
