// Every dialog of the organize area. One is open at a time.
import { FolderOpen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSessions, type Session } from '../../../doc/session'
import { runTask } from '../../../edit/client'
import { parsePageRange } from '../../../read/pageRange'
import { Button, Checkbox, Dialog, NumberInput, RadioGroup, Select, TextInput, toast } from '../../../ui'
import * as act from '../actions'
import type { Level } from '../core/compress'
import type { PageChoice } from '../core/images'
import type { SplitBy } from '../core/split'
import { NUMBERS, numbersOp, NumbersFields, WATERMARK, watermarkOp, WatermarkFields } from './Fields'
import { FileList } from './FileList'
import { MergeDialog } from './MergeDialog'
import styles from './organize.module.css'
import { Preview } from './Preview'

export function Frame({
  title,
  action,
  onAction,
  disabled,
  children
}: {
  title: string
  action: string
  onAction: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Dialog
      open
      onClose={act.close}
      title={title}
      actions={
        <>
          <Button label="Cancel" onClick={act.close} />
          <Button variant="primary" label={action} disabled={disabled} onClick={onAction} />
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          if (!disabled) onAction()
        }}
      >
        {children}
      </form>
    </Dialog>
  )
}

// "1-3, 5" for the pages given; nothing for all of them.
export function rangeText(pages: number[], count: number): string {
  if (pages.length === count) return ''
  const parts: [number, number][] = []
  for (const page of pages) {
    const last = parts[parts.length - 1]
    if (last && page === last[1] + 1) last[1] = page
    else parts.push([page, page])
  }
  return parts.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(', ')
}

type Props = { session: Session; pages?: number[] }

function usePageField({ session, pages }: Props) {
  const count = session.doc.numPages
  const [text, setText] = useState(() => rangeText(pages ?? act.allPages(session), count))
  const chosen = parsePageRange(text, count)
  const field = (
    <TextInput
      label={`Pages (leave empty for all ${count})`}
      value={text}
      onChange={setText}
      error={chosen ? undefined : `Enter pages from 1 to ${count}, such as 1-3, 5`}
    />
  )
  return { field, chosen }
}

// Runs a change after putting the dialog away.
const apply = (session: Session, label: string, op: { type: string; [key: string]: unknown }): void => {
  act.close()
  void act.edit(session, label, op)
}

const SHEET_SIZES = {
  a4: [595.28, 841.89],
  a3: [841.89, 1190.55],
  a5: [419.53, 595.28],
  letter: [612, 792],
  legal: [612, 1008]
}
const MM = 72 / 25.4

function SizeFields({ value, onChange }: { value: SizeChoice; onChange: (v: SizeChoice) => void }) {
  return (
    <>
      <div className={`${styles.row} ${styles.top}`}>
        <Select
          label="Paper"
          value={value.paper}
          onChange={(paper) => onChange({ ...value, paper })}
          options={[
            { value: 'a4', label: 'A4' },
            { value: 'a3', label: 'A3' },
            { value: 'a5', label: 'A5' },
            { value: 'letter', label: 'Letter' },
            { value: 'legal', label: 'Legal' },
            { value: 'custom', label: 'Custom' }
          ]}
        />
        <RadioGroup
          label="Orientation"
          value={value.turn}
          onChange={(turn) => onChange({ ...value, turn })}
          options={[
            { value: 'portrait', label: 'Portrait' },
            { value: 'landscape', label: 'Landscape' }
          ]}
        />
      </div>
      {value.paper === 'custom' && (
        <div className={styles.row}>
          <NumberInput label="Width (mm)" value={value.width} onChange={(width) => onChange({ ...value, width })} min={10} max={2000} />
          <NumberInput label="Height (mm)" value={value.height} onChange={(height) => onChange({ ...value, height })} min={10} max={2000} />
        </div>
      )}
    </>
  )
}

type SizeChoice = { paper: string; turn: string; width: number; height: number }
const A4_CHOICE: SizeChoice = { paper: 'a4', turn: 'portrait', width: 210, height: 297 }

function points({ paper, turn, width, height }: SizeChoice): { width: number; height: number } {
  const [w, h] = SHEET_SIZES[paper as keyof typeof SHEET_SIZES] ?? [width * MM, height * MM]
  const [short, long] = [Math.min(w, h), Math.max(w, h)]
  return turn === 'portrait' ? { width: short, height: long } : { width: long, height: short }
}

function InsertBlank({ session, pages }: Props) {
  const [size, setSize] = useState(A4_CHOICE)
  const at = pages?.[0] ?? session.doc.numPages
  return (
    <Frame title="Insert a blank page" action="Insert" onAction={() => apply(session, 'Inserting a page', { type: 'organize.insertBlank', at, ...points(size) })}>
      <p className={styles.muted}>It goes after page {at}.</p>
      <SizeFields value={size} onChange={setSize} />
    </Frame>
  )
}

function ResizeDialog(props: Props) {
  const { field, chosen } = usePageField(props)
  const [size, setSize] = useState(A4_CHOICE)
  const [mode, setMode] = useState('fit')
  return (
    <Frame
      title="Resize pages"
      action="Resize"
      disabled={!chosen}
      onAction={() => apply(props.session, 'Resizing', { type: 'organize.resize', pages: chosen, mode, ...points(size) })}
    >
      {field}
      <SizeFields value={size} onChange={setSize} />
      <RadioGroup
        label="What is on the page"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'fit', label: 'Scale to fit the new size' },
          { value: 'keep', label: 'Keep its size, in the middle' }
        ]}
      />
    </Frame>
  )
}

function CropDialog(props: Props) {
  const { session } = props
  const { field, chosen } = usePageField(props)
  const [trim, setTrim] = useState({ left: 0, top: 0, right: 0, bottom: 0 })
  const first = chosen?.[0] ?? 1
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const edge = (key: keyof typeof trim, label: string) => (
    <NumberInput label={`${label} (mm)`} value={trim[key]} onChange={(v) => setTrim({ ...trim, [key]: v })} min={0} max={1000} />
  )
  // Each edge as a share of the page, for the outline over the preview.
  const share = (mm: number, of: number): string => `${Math.min(100, (100 * mm * MM) / of)}%`
  return (
    <Frame
      title="Crop pages"
      action="Crop"
      disabled={!chosen || !Object.values(trim).some(Boolean)}
      onAction={() =>
        apply(session, 'Cropping', {
          type: 'organize.crop',
          pages: chosen,
          box: { left: trim.left * MM, top: trim.top * MM, right: trim.right * MM, bottom: trim.bottom * MM }
        })
      }
    >
      {field}
      <div className={styles.row}>
        {edge('left', 'Trim left')}
        {edge('right', 'Trim right')}
        {edge('top', 'Trim top')}
        {edge('bottom', 'Trim bottom')}
      </div>
      <Preview
        watch={`${session.revision}`}
        page={first}
        password={session.password}
        make={async () => {
          const { width, height } = (await session.doc.getPage(first)).getViewport({ scale: 1 })
          setSize({ w: width, h: height })
          return session.bytes
        }}
      >
        {size && (
          <span
            className={styles.kept}
            style={{
              left: share(trim.left, size.w),
              right: share(trim.right, size.w),
              top: share(trim.top, size.h),
              bottom: share(trim.bottom, size.h)
            }}
          />
        )}
      </Preview>
    </Frame>
  )
}

function SplitDialog({ session }: Props) {
  const [how, setHow] = useState('every')
  const [every, setEvery] = useState(1)
  const [ranges, setRanges] = useState('')
  const [megabytes, setMegabytes] = useState(5)
  const run = (): void => {
    const by: SplitBy =
      how === 'every'
        ? { every }
        : how === 'ranges'
          ? { ranges }
          : how === 'size'
            ? { maxBytes: megabytes * 1024 * 1024 }
            : { bookmarks: true }
    act.close()
    void act.splitDocument(session, by)
  }
  return (
    <Frame title="Split into several files" action="Split" disabled={how === 'ranges' && !ranges.trim()} onAction={run}>
      <RadioGroup
        label="Split by"
        value={how}
        onChange={setHow}
        options={[
          { value: 'every', label: 'Number of pages' },
          { value: 'ranges', label: 'Page ranges' },
          { value: 'size', label: 'File size' },
          { value: 'bookmarks', label: 'Bookmarks' }
        ]}
      />
      {how === 'every' && <NumberInput label="Pages in each file" value={every} onChange={setEvery} min={1} max={session.doc.numPages} />}
      {how === 'ranges' && <TextInput label="One file for each range, such as 1-3, 4-6" value={ranges} onChange={setRanges} />}
      {how === 'size' && <NumberInput label="Largest file (MB)" value={megabytes} onChange={setMegabytes} min={1} max={500} />}
      {how === 'bookmarks' && <p className={styles.muted}>A new file begins at each top-level bookmark.</p>}
    </Frame>
  )
}

function StampDialog({ session, pages, kind }: Props & { kind: 'watermark' | 'numbers' }) {
  const { field, chosen } = usePageField({ session, pages })
  const [mark, setMark] = useState(WATERMARK)
  const [numbers, setNumbers] = useState(NUMBERS)
  const op = kind === 'watermark' ? watermarkOp(mark, chosen ?? []) : numbersOp(numbers, chosen ?? [])
  const empty = kind === 'watermark' && !mark.picture && !mark.text.trim()
  return (
    <Frame
      title={kind === 'watermark' ? 'Watermark' : 'Page numbers'}
      action="Add"
      disabled={!chosen || empty}
      onAction={() => apply(session, kind === 'watermark' ? 'Adding the watermark' : 'Numbering pages', op)}
    >
      {chosen && !empty && (
        <Preview
          watch={JSON.stringify({ ...op, image: mark.picture?.name, revision: session.revision })}
          make={(signal) =>
            runTask<Uint8Array>(
              'organize.preview',
              { bytes: session.bytes, password: session.password, page: chosen[0], op },
              { signal }
            )
          }
        />
      )}
      {field}
      {kind === 'watermark' ? <WatermarkFields value={mark} onChange={setMark} /> : <NumbersFields value={numbers} onChange={setNumbers} />}
    </Frame>
  )
}

function PasswordDialog({ session }: Props) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [allow, setAllow] = useState({ printing: true, copying: true, changing: true })
  const protectedNow = session.password !== undefined
  const mismatch = again !== '' && again !== password
  return (
    <Frame
      title={protectedNow ? 'Change the password' : 'Protect with a password'}
      action="Set password"
      disabled={!password || password !== again}
      onAction={() => apply(session, 'Protecting', { type: 'organize.setPassword', newPassword: password, ...allow })}
    >
      <p className={styles.muted}>The file is encrypted with AES-256. A forgotten password cannot be recovered.</p>
      <TextInput label="New password" type="password" value={password} onChange={setPassword} />
      <TextInput label="Repeat the password" type="password" value={again} onChange={setAgain} error={mismatch ? 'The passwords differ' : undefined} />
      <Checkbox label="Allow printing" checked={allow.printing} onChange={(printing) => setAllow({ ...allow, printing })} />
      <Checkbox label="Allow copying text" checked={allow.copying} onChange={(copying) => setAllow({ ...allow, copying })} />
      <Checkbox label="Allow changes" checked={allow.changing} onChange={(changing) => setAllow({ ...allow, changing })} />
      {protectedNow && (
        <div>
          <Button label="Remove the password" onClick={() => apply(session, 'Removing the password', { type: 'organize.removePassword' })} />
        </div>
      )}
    </Frame>
  )
}

function CompressDialog({ session }: Props) {
  const [level, setLevel] = useState('balanced')
  return (
    <Frame
      title="Compress"
      action="Compress"
      onAction={() => {
        act.close()
        void act.compressDocument(session, level as Level)
      }}
    >
      <RadioGroup
        label="Level"
        value={level}
        onChange={setLevel}
        options={[
          { value: 'light', label: 'Light: tidy the file, pictures unchanged' },
          { value: 'balanced', label: 'Balanced: pictures at 150 dpi' },
          { value: 'strong', label: 'Strong: pictures at 96 dpi' }
        ]}
      />
    </Frame>
  )
}

function GrayscaleDialog({ session }: Props) {
  return (
    <Frame
      title="Grayscale"
      action="Make grey"
      onAction={() => {
        act.close()
        void act.makeGrey(session)
      }}
    >
      <p className={styles.muted}>
        Every page is redrawn as a grey picture at 150 dpi. Text will no longer be selectable or searchable, and links and
        form fields are removed. You can undo this until the file is closed.
      </p>
    </Frame>
  )
}

function ExportDialog(props: Props & { kind: 'word' | 'images' | 'text' | 'pictures' }) {
  const { session, kind } = props
  const { field, chosen } = usePageField(props)
  const [format, setFormat] = useState('png')
  const [dpi, setDpi] = useState('150')
  const title = { word: 'PDF to Word', images: 'PDF to pictures', text: 'PDF to text', pictures: 'Extract pictures' }[kind]
  const run = (): void => {
    const pages = chosen!
    act.close()
    if (kind === 'word') void act.exportWord(session, pages)
    else if (kind === 'text') void act.exportText(session, pages)
    else if (kind === 'pictures') void act.exportPictures(session, pages)
    else void act.exportImages(session, pages, { format: format as 'png' | 'jpeg', dpi: Number(dpi) })
  }
  return (
    <Frame title={title} action={kind === 'pictures' ? 'Extract' : 'Convert'} disabled={!chosen} onAction={run}>
      {kind === 'word' && (
        <p className={styles.muted}>
          Text, headings, simple tables and pictures are carried over. Complex layouts will differ from the original.
        </p>
      )}
      {field}
      {kind === 'images' && (
        <div className={styles.row}>
          <Select
            label="Format"
            value={format}
            onChange={setFormat}
            options={[
              { value: 'png', label: 'PNG' },
              { value: 'jpeg', label: 'JPEG' }
            ]}
          />
          <Select
            label="Resolution"
            value={dpi}
            onChange={setDpi}
            options={[
              { value: '72', label: '72 dpi (screen)' },
              { value: '150', label: '150 dpi' },
              { value: '300', label: '300 dpi (print)' }
            ]}
          />
        </div>
      )}
    </Frame>
  )
}

function DoneDialog({ title, message, path }: { title: string; message: string; path?: string }) {
  return (
    <Dialog
      open
      onClose={act.close}
      title={title}
      actions={
        <>
          {path && (
            <Button
              label="Show in folder"
              icon={<FolderOpen />}
              onClick={() => void window.studio.showInFolder(path).catch((e) => toast(e.message, 'error'))}
            />
          )}
          <Button variant="primary" label="Done" onClick={act.close} />
        </>
      }
    >
      <p className={styles.muted} data-selectable>
        {message}
      </p>
    </Dialog>
  )
}

export function OrganizeDialogs() {
  const request = act.useDialog((s) => s.request)
  const sessions = useSessions((s) => s.sessions)
  if (!request) return null
  if (request.kind === 'done') return <DoneDialog {...request} />
  if (request.kind === 'merge') return <MergeDialog sessionId={request.sessionId} files={request.files} />
  if (request.kind === 'fromPictures') return <PicturesDialog files={request.files} />
  const session = sessions.find((s) => s.id === request.sessionId)
  if (!session) return null
  const props = { session, pages: request.pages }
  switch (request.kind) {
    case 'split':
      return <SplitDialog {...props} />
    case 'crop':
      return <CropDialog {...props} />
    case 'resize':
      return <ResizeDialog {...props} />
    case 'insertBlank':
      return <InsertBlank {...props} />
    case 'watermark':
    case 'numbers':
      return <StampDialog {...props} kind={request.kind} />
    case 'password':
      return <PasswordDialog {...props} />
    case 'compress':
      return <CompressDialog {...props} />
    case 'grayscale':
      return <GrayscaleDialog {...props} />
    default:
      return <ExportDialog {...props} kind={request.kind} />
  }
}

function PicturesDialog({ files }: { files: Parameters<typeof act.picturesToPdf>[0] }) {
  const [order, setOrder] = useState(files)
  const [page, setPage] = useState('fit')
  const [margin, setMargin] = useState(0)
  const move = (from: number, to: number): void => {
    const next = [...order]
    next.splice(to, 0, ...next.splice(from, 1))
    setOrder(next)
  }
  return (
    <Frame
      title="Pictures to PDF"
      action="Make PDF"
      disabled={!order.length}
      onAction={() => {
        act.close()
        void act.picturesToPdf(order, { page: page as PageChoice, margin: margin * MM })
      }}
    >
      <FileList names={order.map((f) => f.name)} onMove={move} onRemove={(i) => setOrder(order.filter((_, at) => at !== i))} />
      <div>
        <Button
          label="Add pictures"
          onClick={() => void window.studio.pickFiles('images', true).then((more) => setOrder((now) => [...now, ...more]))}
        />
      </div>
      <div className={styles.row}>
        <Select
          label="Page size"
          value={page}
          onChange={setPage}
          options={[
            { value: 'fit', label: 'Same as the picture' },
            { value: 'a4', label: 'A4' },
            { value: 'letter', label: 'Letter' }
          ]}
        />
        <NumberInput label="Margin (mm)" value={margin} onChange={setMargin} min={0} max={50} />
      </div>
    </Frame>
  )
}
