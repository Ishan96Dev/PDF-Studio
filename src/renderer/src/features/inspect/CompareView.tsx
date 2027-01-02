import { ArrowLeftRight, ChevronLeft, ChevronRight, CopyCheck, FolderOpen } from 'lucide-react'
import { useEffect, useRef, useState, type UIEvent } from 'react'
import { runBusy } from '../../app/busy'
import { openFiles } from '../../app/commands'
import { useSessions, type Session } from '../../doc/session'
import { Button, IconButton, Select, Toggle, toast } from '../../ui'
import { compareSessions, pixelDifference, type Difference } from './compareDocs'
import styles from './inspect.module.css'
import { CanvasSheet, PageSheet } from './PageSheet'
import { stamp, useCompare } from './store'

const TONE = { added: 'added', removed: 'removed', changed: 'changed', visual: 'changed', 'page-added': 'added', 'page-removed': 'removed' }
const WORD = { added: 'Added', removed: 'Removed', changed: 'Changed', visual: 'Looks', 'page-added': 'New page', 'page-removed': 'Gone' }

// Which two to compare: as chosen, else the first two open.
function useSides(active: Session | null) {
  const sessions = useSessions((s) => s.sessions)
  const { leftId, rightId } = useCompare()
  const left = sessions.find((s) => s.id === leftId) ?? active ?? sessions[0]
  const right = sessions.find((s) => s.id === rightId) ?? sessions.find((s) => s !== left)
  return { sessions, left, right }
}

function Pixels({ left, right, pair }: { left: Session; right: Session; pair: [number, number] }) {
  const [picture, setPicture] = useState<HTMLCanvasElement | null>(null)
  const [count, setCount] = useState<number>()
  const [a, b] = pair
  useEffect(() => {
    const stop = new AbortController()
    setPicture(null)
    setCount(undefined)
    pixelDifference(left, right, [a, b], stop.signal)
      .then((found) => {
        if (stop.signal.aborted) return
        setPicture(found.picture)
        setCount(found.boxes.length)
      })
      .catch((error) => !stop.signal.aborted && console.error(error))
    return () => stop.abort()
  }, [left.doc, right.doc, a, b])
  return (
    <div className={styles.column}>
      <p className={styles.caption} role="status">
        {count === undefined ? 'Comparing pixels…' : count ? 'Pixels that differ are shown in red.' : 'These pages look the same.'}
      </p>
      <CanvasSheet canvas={picture} label="Pixel differences" />
    </div>
  )
}

function Results({ left, right }: { left: Session; right: Session }) {
  const { pairs, differences, view, selected } = useCompare()
  const [pixels, setPixels] = useState(false)
  const columns = useRef<(HTMLDivElement | null)[]>([])
  const at = pairs.findIndex((p) => p[0] === view[0] && p[1] === view[1])
  // A change can join pages that are not a pair; step from the page it is on.
  const near = at >= 0 ? at : Math.max(0, pairs.findIndex((p) => p[1] === view[1] || p[0] === view[0]))
  const current: Difference | undefined = differences[selected]
  const both = view[0] !== null && view[1] !== null

  const select = (i: number): void => useCompare.setState({ selected: i, view: differences[i].pair })
  const turn = (to: number): void => useCompare.setState({ view: pairs[to], selected: -1 })
  // The two sides move together.
  const follow = (from: number) => (event: UIEvent<HTMLDivElement>) => {
    const other = columns.current[1 - from]
    const top = event.currentTarget.scrollTop
    if (other && Math.abs(other.scrollTop - top) > 1) other.scrollTop = top
  }

  // The marks of every change on the page shown, or only of the one chosen.
  const marks = (side: 'left' | 'right', page: number) => {
    if (current) return current.pair[side === 'left' ? 0 : 1] === page ? current[side] : []
    return differences.filter((d) => d.pair[side === 'left' ? 0 : 1] === page).flatMap((d) => d[side])
  }

  const side = (which: 0 | 1, session: Session, title: string) => {
    const page = view[which]
    return (
      <div
        className={styles.column}
        ref={(element) => void (columns.current[which] = element)}
        onScroll={follow(which)}
      >
        <p className={styles.caption}>
          {title}
          {page !== null && ` · page ${page} of ${session.doc.numPages}`}
        </p>
        {page === null ? (
          <div className={styles.empty}>
            <p>No matching page.</p>
          </div>
        ) : (
          <PageSheet
            doc={session.doc}
            page={page}
            label={`${title} page ${page}`}
            marks={marks(which ? 'right' : 'left', page)}
            tone={current ? TONE[current.kind] : which ? 'added' : 'removed'}
          />
        )}
      </div>
    )
  }

  return (
    <div className={styles.results}>
      <div className={styles.sides}>
        <div className={styles.columns}>
          {pixels && both ? (
            <Pixels left={left} right={right} pair={view as [number, number]} />
          ) : (
            <>
              {side(0, left, 'Original')}
              {side(1, right, 'Changed')}
            </>
          )}
        </div>
        <div className={styles.pager}>
          <IconButton label="Previous pages" icon={<ChevronLeft />} disabled={near <= 0} onClick={() => turn(near - 1)} />
          <span>
            {near + 1} of {pairs.length}
          </span>
          <IconButton label="Next pages" icon={<ChevronRight />} disabled={near >= pairs.length - 1} onClick={() => turn(near + 1)} />
          <Toggle label="Pixel differences" checked={pixels && both} disabled={!both} onChange={setPixels} />
        </div>
      </div>
      <aside className={styles.changes} aria-label="Changes">
        <h2 role="status">
          {differences.length ? `${differences.length} ${differences.length === 1 ? 'change' : 'changes'}` : 'No differences'}
        </h2>
        {differences.length ? (
          <ol>
            {differences.map((d, i) => (
              <li key={i}>
                <button type="button" className={styles.item} aria-current={i === selected || undefined} onClick={() => select(i)}>
                  <span className={styles.badge} data-tone={TONE[d.kind]}>
                    {WORD[d.kind]}
                  </span>
                  <span className={styles.itemTitle}>{d.title}</span>
                  <span className={styles.itemDetail}>{d.detail}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.muted}>The two files have the same text and look the same.</p>
        )}
      </aside>
    </div>
  )
}

export function CompareView({ session }: { session: Session | null }) {
  const { sessions, left, right } = useSides(session)
  const key = useCompare((s) => s.key)
  const wanted = left && right ? `${stamp(left)}|${stamp(right)}` : ''
  const ready = key !== '' && key === wanted
  const options = sessions.map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.name}` }))

  const run = async (): Promise<void> => {
    const result = await runBusy('Comparing', (signal, progress) => compareSessions(left, right!, signal, progress))
    if (!result) return
    useCompare.setState({
      ...result,
      key: wanted,
      leftId: left.id,
      rightId: right!.id,
      view: result.differences[0]?.pair ?? result.pairs[0],
      selected: result.differences.length ? 0 : -1
    })
    if (!result.differences.length) toast('No differences found.', 'success')
  }

  if (!left || !right) {
    return (
      <div className={styles.view}>
        <header className={styles.intro}>
          <h1>Compare</h1>
          <p>See what changed between two versions of a document.</p>
        </header>
        <div className={styles.empty}>
          <p>{left ? `${left.name} is open. Open the other version to compare it with.` : 'Open the two files you want to compare.'}</p>
          <Button variant="primary" label={left ? 'Open another PDF' : 'Open PDFs'} icon={<FolderOpen />} onClick={openFiles} />
        </div>
      </div>
    )
  }

  return (
    <div className={styles.compare}>
      <div className={styles.pickers}>
        <Select label="Original" value={left.id} onChange={(id) => useCompare.setState({ leftId: id, rightId: right.id })} options={options} />
        <IconButton label="Swap the two files" icon={<ArrowLeftRight />} onClick={() => useCompare.setState({ leftId: right.id, rightId: left.id })} />
        <Select label="Changed" value={right.id} onChange={(id) => useCompare.setState({ rightId: id, leftId: left.id })} options={options} />
        <Button label="Open file" icon={<FolderOpen />} onClick={openFiles} />
        <Button variant="primary" label="Compare" icon={<CopyCheck />} disabled={left === right} onClick={() => void run()} />
      </div>
      {ready ? (
        <Results left={left} right={right} />
      ) : (
        <div className={styles.empty}>
          <p>{left === right ? 'Choose two different files.' : 'Choose Compare to list the differences in text and looks.'}</p>
        </div>
      )}
    </div>
  )
}
