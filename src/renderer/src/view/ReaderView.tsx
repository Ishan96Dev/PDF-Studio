import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useSessions, type Session } from '../doc/session'
import styles from './PageView.module.css'
import { reflow, type Block, type TextPiece } from './reflow'
import { useView } from './state'

// The text already read, so that coming back to it shows it at once.
const readBefore = new WeakMap<PDFDocumentProxy, Map<number, Block[]>>()

function ReaderPage({ doc, number, near }: { doc: PDFDocumentProxy; number: number; near: boolean }) {
    // The text, and the document it was read from: after an edit the old text
  // stays until the new is read.
  const [read, setRead] = useState<{ doc: PDFDocumentProxy; blocks: Block[] } | null>(() => {
    const blocks = readBefore.get(doc)?.get(number)
    return blocks ? { doc, blocks } : null
  })
  const blocks = read?.blocks
  useEffect(() => {
    if (!near || read?.doc === doc) return
    let left = false
    void (async () => {
      const content = await (await doc.getPage(number)).getTextContent()
      if (left) return
      const blocks = reflow(content.items.filter((item) => 'str' in item) as TextPiece[])
      readBefore.set(doc, (readBefore.get(doc) ?? new Map()).set(number, blocks))
      setRead({ doc, blocks })
    })().catch((error) => !left && console.error(error))
    return () => void (left = true)
  }, [doc, number, near, read])

  return (
    <section className={styles.section} data-page={number} aria-label={`Page ${number}`}>
      <span className={styles.number} data-page-label>
        Page {number}
      </span>
      {blocks?.map((block, i) => (block.heading ? <h2 key={i}>{block.text}</h2> : <p key={i}>{block.text}</p>))}
      {blocks?.length === 0 && <p className={styles.empty}>No text on this page.</p>}
    </section>
  )
}

export function ReaderView({ session }: { session: Session }) {
  const { id, doc, page } = session
  const jump = useView((s) => s.jumps[id] ?? 0)
  const scroller = useRef<HTMLDivElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const lastTop = useRef(0)
  // Text is read as its place comes near, and then kept.
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set())
  // There is no page to fit here, so a fit reads as 100%.
  const zoom = typeof session.zoom === 'number' ? session.zoom : 1

  useEffect(() => {
    useView.setState(({ zoom: all }) => ({ zoom: { ...all, [id]: zoom } }))
  }, [id, zoom])

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const found = entries.filter((e) => e.isIntersecting).map((e) => Number((e.target as HTMLElement).dataset.page))
        if (found.length) setNear((old) => new Set([...old, ...found]))
      },
      { root: scroller.current, rootMargin: '100% 0px' }
    )
    for (const section of column.current!.children) observer.observe(section)
    return () => observer.disconnect()
  }, [doc])

  // Also run as text arrives, which moves the page that was jumped to.
  const settling = useRef(true)
  useLayoutEffect(() => {
    settling.current = true
  }, [jump])
  useLayoutEffect(() => {
    if (!settling.current) return
    // Measured from the first page, so page 1 shows the top of the sheet.
    const sections = column.current!.children as HTMLCollectionOf<HTMLElement>
    scroller.current!.scrollTop = sections[Math.min(page, sections.length) - 1].offsetTop - sections[0].offsetTop
    lastTop.current = scroller.current!.scrollTop
  })

  const onScroll = (): void => {
    const element = scroller.current!
    if (Math.abs(element.scrollTop - lastTop.current) < 1) return
    lastTop.current = element.scrollTop
    settling.current = false
    // The first page still showing below a third of the way down.
    const line = element.scrollTop + element.clientHeight / 3
    const sections = [...column.current!.children] as HTMLElement[]
    const found = sections.findIndex((s) => s.offsetTop + s.offsetHeight > line)
    const now = found < 0 ? sections.length : found + 1
    if (now !== page) useSessions.getState().update(id, { page: now })
  }

  return (
    <div
      ref={scroller}
      className={styles.reader}
      role="region"
      aria-label="Pages"
      tabIndex={0}
      data-night={session.night || undefined}
      onScroll={onScroll}
      onWheel={() => (settling.current = false)}
    >
      <div ref={column} className={styles.column} style={{ '--reader-zoom': zoom } as CSSProperties}>
        {Array.from({ length: doc.numPages }, (_, i) => (
          <ReaderPage key={i} doc={doc} number={i + 1} near={near.has(i + 1)} />
        ))}
      </div>
    </div>
  )
}
