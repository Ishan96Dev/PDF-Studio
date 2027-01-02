import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ChevronRight, ExternalLink } from 'lucide-react'
import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { safeLink } from '../../../shared/links'
import type { Session } from '../doc/session'
import { pageOf } from '../view/destination'
import { scrollToPage, useView } from '../view/state'
import { moveFocus, Note, readable, useFromDocument } from './common'
import styles from './SidePanel.module.css'

// More than anyone reads through; a file may claim any number.
const MOST = 2000

type Mark = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number]
type Row = { mark: Mark; key: string; level: number; open?: boolean }

// Which groups the user has opened or closed, against how the file has them.
const turnedBy = new WeakMap<PDFDocumentProxy, ReadonlySet<string>>()

// The bookmarks showing, in order. Not by recursion: a file may nest them any depth.
function rowsOf(marks: Mark[], turned: ReadonlySet<string>): Row[] {
  const rows: Row[] = []
  const waiting: Row[] = []
  const wait = (list: Mark[], under: string, level: number): void => {
    for (let i = Math.min(list.length, MOST) - 1; i >= 0; i--) {
      waiting.push({ mark: list[i], key: `${under}.${i}`, level })
    }
  }
  wait(marks, '', 1)
  while (waiting.length && rows.length < MOST) {
    const row = waiting.pop()!
    if (row.mark.items.length) {
      // A negative count is a group the file keeps closed.
      row.open = !((row.mark.count ?? 0) < 0) !== turned.has(row.key)
      if (row.open) wait(row.mark.items, row.key, row.level + 1)
    }
    rows.push(row)
  }
  return rows
}

export function Bookmarks({ session }: { session: Session }) {
  const { id, doc } = session
  const { data, failed } = useFromDocument(() => doc.getOutline())
  const [turned, setTurned] = useState(() => turnedBy.get(doc) ?? new Set<string>())
  const [focused, setFocused] = useState('.0')
  const tree = useRef<HTMLDivElement>(null)

  if (failed) return <Note>The bookmarks couldn&apos;t be read.</Note>
  if (data === undefined) return <Note>Reading bookmarks…</Note>
  if (!data?.length) return <Note>This file has no bookmarks.</Note>

  const rows = rowsOf(data, turned)
  const turn = (key: string): void => {
    const next = new Set(turned)
    if (!next.delete(key)) next.add(key)
    turnedBy.set(doc, next)
    setTurned(next)
  }
  // The same rules as a link on a page: web and mail addresses, asked about
  // first. Nothing else a bookmark can ask for is ever done. One that only heads
  // a group opens and closes it.
  const follow = async ({ mark: { url, dest }, key, open }: Row): Promise<void> => {
    if (open !== undefined && !dest && !safeLink(url)) return turn(key)
    const address = safeLink(url)
    if (address) return useView.setState({ link: { url: address, open: true } })
    const page = dest ? await pageOf(doc, dest) : undefined
    if (page) scrollToPage(id, page)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [...tree.current!.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const at = items.indexOf(event.target as HTMLElement)
    const row = rows[at]
    if (!row) return
    if (event.key === 'Enter' || event.key === ' ') void follow(row)
    else if (event.key === 'ArrowRight') {
      if (row.open === false) turn(row.key)
      else if (row.open) items[at + 1]?.focus()
    } else if (event.key === 'ArrowLeft') {
      if (row.open) turn(row.key)
      else items[rows.findLastIndex((r, i) => i < at && r.level < row.level)]?.focus()
    } else return moveFocus(event)
    event.preventDefault()
  }

  // Room for a mark before each title only if some row has one, so that a plain
  // list lines up with the heading.
  const marked = rows.some((row) => row.open !== undefined || safeLink(row.mark.url))

  // The one row that Tab reaches; the first, if it has been closed away.
  const stop = rows.some((row) => row.key === focused) ? focused : rows[0].key

  return (
    <div ref={tree} className={styles.list} role="tree" aria-label="Bookmarks" onKeyDown={onKeyDown}>
      {rows.map((row) => {
        const { mark, key, level, open } = row
        const external = safeLink(mark.url)
        return (
          <div
            key={key}
            className={styles.mark}
            role="treeitem"
            aria-level={level}
            aria-expanded={open}
            aria-disabled={open === undefined && !external && !mark.dest ? true : undefined}
            title={external ?? undefined}
            tabIndex={key === stop ? 0 : -1}
            data-item
            style={{ '--level': level } as CSSProperties}
            onFocus={() => setFocused(key)}
            onClick={() => void follow(row)}
          >
            {marked && (
              <span
                className={styles.twist}
                aria-hidden="true"
                onClick={
                  open === undefined
                    ? undefined
                    : (event) => {
                        event.stopPropagation()
                        turn(key)
                      }
                }
              >
                {open !== undefined && <ChevronRight />}
                {open === undefined && external && <ExternalLink />}
              </span>
            )}
            <span className={styles.title}>{readable(mark.title)}</span>
          </div>
        )
      })}
      {rows.length === MOST && <Note>Only the first {MOST} bookmarks are listed.</Note>}
    </div>
  )
}
