import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, FilePlus2, FolderOpen, ScanText, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { runBusy } from '../../app/busy'
import { openFiles } from '../../app/commands'
import { useSessions, type Session } from '../../doc/session'
import { parsePageRange } from '../../read/pageRange'
import { Button, Checkbox, IconButton, Select, Tabs, TextInput, toast } from '../../ui'
import { showTask } from '../show'
import { renderPage, tidy, type Tidying } from './canvas'
import styles from './inspect.module.css'
import { CanvasSheet } from './PageSheet'
import { makeSearchable, picturesToPdf, tidyPages, type PageSize } from './scan'
import { addPictures, useScan, type ScanTab } from './store'

type Which = { which: 'all' | 'current' | 'range'; range: string }

const chosenPages = (session: Session, { which, range }: Which): number[] | null =>
  which === 'current' ? [session.page] : parsePageRange(which === 'all' ? '' : range, session.doc.numPages)

const pagesText = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`

function PagePick({ session, value, onChange }: { session: Session; value: Which; onChange: (v: Which) => void }) {
  return (
    <div className={styles.fields}>
      <Select
        label="Pages"
        value={value.which}
        onChange={(which) => onChange({ ...value, which: which as Which['which'] })}
        options={[
          { value: 'all', label: `All ${pagesText(session.doc.numPages)}` },
          { value: 'current', label: `This page (${session.page})` },
          { value: 'range', label: 'Chosen pages' }
        ]}
      />
      {value.which === 'range' && (
        <TextInput
          label="Page numbers"
          value={value.range}
          onChange={(range) => onChange({ ...value, range })}
          error={value.range && !chosenPages(session, value) ? 'Use numbers such as 1-3, 5' : undefined}
        />
      )}
    </div>
  )
}

function NeedsDocument() {
  return (
    <div className={styles.empty}>
      <p>Open a scanned PDF to work on it.</p>
      <Button variant="primary" label="Open PDF" icon={<FolderOpen />} onClick={openFiles} />
    </div>
  )
}

function Recognise({ session }: { session: Session }) {
  const [pick, setPick] = useState<Which>({ which: 'all', range: '' })
  const [skip, setSkip] = useState(true)
  const pages = chosenPages(session, pick)
  const run = async (): Promise<void> => {
    const found = await runBusy('Reading text', (signal, progress) =>
      makeSearchable(session, pages!, skip, signal, progress)
    )
    if (found === undefined) return
    if (!found) return toast(skip ? 'No page needed reading, or no words were found.' : 'No words were found.')
    toast(`Text added to ${pagesText(found)}. Save to keep it.`, 'success')
    showTask('read')
  }
  return (
    <section className={styles.card}>
      <p className={styles.lead}>
        Adds invisible text over pictures of text, so you can search, select and copy it. English, on this computer. The
        page looks the same.
      </p>
      <PagePick session={session} value={pick} onChange={setPick} />
      <Checkbox label="Skip pages that already have text" checked={skip} onChange={setSkip} />
      <div className={styles.actions}>
        <Button
          variant="primary"
          label="Recognise text"
          icon={<ScanText />}
          disabled={!pages?.length}
          onClick={() => void run()}
        />
      </div>
    </section>
  )
}

const TIDY: Tidying = { straighten: true, whiten: true, despeckle: false, color: 'keep' }

function TidyOptions({ value, onChange }: { value: Tidying; onChange: (v: Tidying) => void }) {
  return (
    <div className={styles.fields}>
      <Checkbox label="Straighten tilted pages" checked={value.straighten} onChange={(straighten) => onChange({ ...value, straighten })} />
      <Checkbox label="Whiten shaded paper" checked={value.whiten} onChange={(whiten) => onChange({ ...value, whiten })} />
      <Checkbox label="Remove specks" checked={value.despeckle} onChange={(despeckle) => onChange({ ...value, despeckle })} />
      <Select
        label="Colour"
        value={value.color}
        onChange={(color) => onChange({ ...value, color: color as Tidying['color'] })}
        options={[
          { value: 'keep', label: 'Keep colours' },
          { value: 'gray', label: 'Grayscale' },
          { value: 'bw', label: 'Black and white' }
        ]}
      />
    </div>
  )
}

// The current page, before and after.
function Preview({ session, how }: { session: Session; how: Tidying }) {
  const [shown, setShown] = useState<{ before: HTMLCanvasElement; after: HTMLCanvasElement } | null>(null)
  const page = session.page
  const go = (to: number): void => useSessions.getState().update(session.id, { page: to })
  const { straighten, whiten, despeckle, color } = how

  useEffect(() => {
    const stop = new AbortController()
    setShown(null)
    // Drawn as it will be kept, so what is seen is what is made.
    renderPage(session.doc, page, 200 / 72, stop.signal)
      .then(({ canvas }) => {
        if (stop.signal.aborted) return
        const after = tidy(canvas, { straighten, whiten, despeckle, color })
        // A canvas can only be in one place.
        const copy = document.createElement('canvas')
        copy.width = after.width
        copy.height = after.height
        copy.getContext('2d')!.drawImage(after, 0, 0)
        setShown({ before: canvas, after: copy })
      })
      .catch((error) => !stop.signal.aborted && console.error(error))
    return () => stop.abort()
  }, [session.doc, page, straighten, whiten, despeckle, color])

  return (
    <div className={styles.preview}>
      <div className={styles.pair}>
        <figure>
          <figcaption>Before</figcaption>
          <CanvasSheet canvas={shown?.before ?? null} label={`Page ${page} before`} />
        </figure>
        <figure>
          <figcaption>After</figcaption>
          <CanvasSheet canvas={shown?.after ?? null} label={`Page ${page} after`} />
        </figure>
      </div>
      <div className={styles.pager}>
        <IconButton label="Previous page" icon={<ChevronLeft />} disabled={page <= 1} onClick={() => go(page - 1)} />
        <span>
          Page {page} of {session.doc.numPages}
        </span>
        <IconButton label="Next page" icon={<ChevronRight />} disabled={page >= session.doc.numPages} onClick={() => go(page + 1)} />
      </div>
    </div>
  )
}

function Tidy({ session }: { session: Session }) {
  const [pick, setPick] = useState<Which>({ which: 'all', range: '' })
  const [how, setHow] = useState(TIDY)
  const [searchable, setSearchable] = useState(true)
  const pages = chosenPages(session, pick)
  const run = async (): Promise<void> => {
    const done = await runBusy('Cleaning pages', async (signal, progress) => {
      await tidyPages(session, pages!, how, searchable, signal, progress)
      return true
    })
    if (!done) return
    toast(`${pagesText(pages!.length)} cleaned. Undo brings the originals back.`, 'success')
    showTask('read')
  }
  return (
    <div className={styles.split}>
      <section className={styles.card}>
        <p className={styles.lead}>
          Each chosen page becomes a clean picture. Its text, links, comments and form fields are replaced.
        </p>
        <PagePick session={session} value={pick} onChange={setPick} />
        <TidyOptions value={how} onChange={setHow} />
        <Checkbox label="Make searchable afterwards" checked={searchable} onChange={setSearchable} />
        <div className={styles.actions}>
          <Button variant="primary" label="Clean up pages" icon={<Wand2 />} disabled={!pages?.length} onClick={() => void run()} />
        </div>
      </section>
      <Preview session={session} how={how} />
    </div>
  )
}

function Pictures() {
  const pictures = useScan((s) => s.pictures)
  const [size, setSize] = useState<PageSize>('a4')
  const [how, setHow] = useState(TIDY)
  const [searchable, setSearchable] = useState(true)
  const set = (next: typeof pictures): void => useScan.setState({ pictures: next })
  const move = (from: number, by: number): void => {
    const next = [...pictures]
    next.splice(from + by, 0, ...next.splice(from, 1))
    set(next)
  }
  const add = (): void =>
    void window.studio
      .pickFiles('images', true)
      .then((files) => files.length && addPictures(files))
      .catch((error) => toast((error as Error).message, 'error'))
  const run = async (): Promise<void> => {
    const bytes = await runBusy('Making a PDF', (signal, progress) =>
      picturesToPdf(pictures, { size, how, searchable }, signal, progress)
    )
    if (!bytes) return
    await useSessions.getState().openBytes('Scan.pdf', bytes)
    set([])
    showTask('read')
  }
  return (
    <div className={styles.split}>
      <section className={styles.card}>
        <p className={styles.lead}>Turn photos or scans of pages into one PDF. Each picture is a page, in this order.</p>
        <div className={styles.fields}>
          <Select
            label="Page size"
            value={size}
            onChange={(v) => setSize(v as PageSize)}
            options={[
              { value: 'a4', label: 'A4' },
              { value: 'letter', label: 'US Letter' },
              { value: 'picture', label: 'Same shape as picture' }
            ]}
          />
        </div>
        <TidyOptions value={how} onChange={setHow} />
        <Checkbox label="Make searchable" checked={searchable} onChange={setSearchable} />
        <div className={styles.actions}>
          <Button label="Add pictures" icon={<FilePlus2 />} onClick={add} />
          <Button variant="primary" label="Create PDF" icon={<ScanText />} disabled={!pictures.length} onClick={() => void run()} />
        </div>
      </section>
      {pictures.length ? (
        <ol className={styles.files} aria-label="Pictures">
          {pictures.map((picture, i) => (
            <li key={picture.key}>
              <span className={styles.number}>{i + 1}</span>
              <span className={styles.name} title={picture.name}>
                {picture.name}
              </span>
              <IconButton label={`Move ${picture.name} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton label={`Move ${picture.name} down`} icon={<ArrowDown />} disabled={i === pictures.length - 1} onClick={() => move(i, 1)} />
              <IconButton label={`Remove ${picture.name}`} icon={<Trash2 />} onClick={() => set(pictures.filter((p) => p !== picture))} />
            </li>
          ))}
        </ol>
      ) : (
        <div className={styles.empty}>
          <p>No pictures yet. PNG, JPEG and WebP can be added.</p>
        </div>
      )}
    </div>
  )
}

export function ScanView({ session }: { session: Session | null }) {
  const tab = useScan((s) => s.tab)
  // Read again once the document has changed.
  const key = session ? `${session.id}-${session.revision}` : 'none'
  return (
    <div className={styles.view}>
      <header className={styles.intro}>
        <h1>Scan</h1>
        <p>{session ? session.name : 'Work with scanned pages and pictures of pages.'}</p>
      </header>
      <Tabs
        label="Scan tools"
        value={tab}
        onChange={(next) => useScan.setState({ tab: next as ScanTab })}
        tabs={[
          { value: 'read', label: 'Make searchable', content: session ? <Recognise key={key} session={session} /> : <NeedsDocument /> },
          { value: 'tidy', label: 'Straighten and clean', content: session ? <Tidy key={key} session={session} /> : <NeedsDocument /> },
          { value: 'pictures', label: 'Pictures to PDF', content: <Pictures /> }
        ]}
      />
    </div>
  )
}
