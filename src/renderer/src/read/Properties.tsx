import { PDFDateString, type PDFDocumentProxy } from 'pdfjs-dist'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '../doc/session'
import { readable, useFromDocument } from '../panels/common'
import { Button } from '../ui'
import styles from './Read.module.css'
import { countWords } from './stats'
import { hasText, NO_TEXT, readPages } from './text'

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kilo = bytes / 1024
  return kilo < 1024 ? `${Math.round(kilo)} KB` : `${(kilo / 1024).toFixed(1)} MB`
}

// What the file says is not to be trusted to be text, let alone a date.
const text = (value: unknown): string => (typeof value === 'string' ? readable(value, '') : '')

function date(value: unknown): string {
  const when = typeof value === 'string' ? PDFDateString.toDateObject(value) : null
  if (!when || Number.isNaN(when.getTime())) return ''
  return when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{children || <span className={styles.unset}>Not set</span>}</dd>
    </div>
  )
}

function Details({ session }: { session: Session }) {
  const { doc, name, path, size } = session
  const { data, failed } = useFromDocument(() => doc.getMetadata())
  const info = (data?.info ?? {}) as Record<string, unknown>
  // Still on its way, which is not the same as not set.
  const from = (value: string): string => (data || failed ? value : '…')
  return (
    <dl className={styles.details} data-selectable>
      <Row label="Name">{readable(name)}</Row>
      <Row label="Title">{from(text(info.Title))}</Row>
      <Row label="Author">{from(text(info.Author))}</Row>
      {text(info.Subject) && <Row label="Subject">{text(info.Subject)}</Row>}
      <Row label="Pages">{doc.numPages}</Row>
      <Row label="Size">{fileSize(size)}</Row>
      <Row label="Created">{from(date(info.CreationDate))}</Row>
      <Row label="Modified">{from(date(info.ModDate))}</Row>
      <Row label="PDF version">{from(text(info.PDFFormatVersion))}</Row>
      {/* A long path wraps between folders, not in the middle of a name. */}
      <Row label="Folder">
        {path
          .slice(0, -name.length - 1)
          .split('\\')
          .map((part, i) => (
            <Fragment key={i}>
              {i > 0 && '\\'}
              <wbr />
              {readable(part, '')}
            </Fragment>
          ))}
      </Row>
    </dl>
  )
}

// The count of each document, once made. Null where there is no text.
const counted = new WeakMap<PDFDocumentProxy, number | null>()

type Count = { read?: number; words?: number | null; failed?: boolean }

function Words({ doc }: { doc: PDFDocumentProxy }) {
  const [count, setCount] = useState<Count>(() => ({ words: counted.get(doc) }))
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])

  const start = async (): Promise<void> => {
    const mine = (stop.current = new AbortController())
    setCount({ read: 0 })
    try {
      const pages = await readPages(doc, mine.signal, (read) => read % 25 === 0 && setCount({ read }))
      const words = hasText(pages) ? countWords(pages.map((page) => page.text)) : null
      counted.set(doc, words)
      setCount({ words })
    } catch (error) {
      if (mine.signal.aborted || doc.loadingTask.destroyed) return
      console.error(error)
      setCount({ failed: true })
    }
  }

  const { read, words, failed } = count
  return (
    <div className={styles.words} role="status">
      {words === undefined ? (
        <>
          <Button
            label={read === undefined ? 'Count words' : 'Counting…'}
            disabled={read !== undefined}
            onClick={() => void start()}
          />
          {!!read && <p className={styles.note}>{`Page ${read} of ${doc.numPages}`}</p>}
          {failed && <p className={styles.note}>The words couldn&apos;t be counted.</p>}
        </>
      ) : words === null ? (
        <p className={styles.note}>{NO_TEXT}</p>
      ) : (
        <p className={styles.total} data-testid="word-count">
          {words.toLocaleString()} {words === 1 ? 'word' : 'words'}
        </p>
      )}
    </div>
  )
}

export function Properties({ session }: { session: Session }) {
  return (
    <>
      <Details session={session} />
      <h2 className={styles.heading}>Words</h2>
      <Words doc={session.doc} />
    </>
  )
}
