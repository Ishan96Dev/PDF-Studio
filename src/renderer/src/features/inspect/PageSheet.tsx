// A page of a document (or a canvas made from one) with boxes marked on it.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { pageGeometry, type PdfRect } from '../overlay'
import { renderPage } from './canvas'
import styles from './inspect.module.css'

// A canvas as it stands, at the width of its column.
export function CanvasSheet({ canvas, label }: { canvas: HTMLCanvasElement | null; label: string }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (canvas) host.current?.replaceChildren(canvas)
    else host.current?.replaceChildren()
  }, [canvas])
  return <div ref={host} className={styles.sheet} role="img" aria-label={label} />
}

type Mark = { style: CSSProperties }

export function PageSheet({
  doc,
  page,
  label,
  marks = [],
  tone
}: {
  doc: PDFDocumentProxy
  page: number
  label: string
  marks?: PdfRect[]
  tone?: string
}) {
  const [drawn, setDrawn] = useState<{ canvas: HTMLCanvasElement; viewport: ReturnType<typeof pageGeometry> } | null>(null)
  const first = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const stop = new AbortController()
    setDrawn(null)
    renderPage(doc, page, 1.5, stop.signal)
      .then(({ canvas, viewport }) => !stop.signal.aborted && setDrawn({ canvas, viewport: pageGeometry(viewport) }))
      .catch((error) => !stop.signal.aborted && console.error(error))
    return () => stop.abort()
  }, [doc, page])

  const at: Mark[] = drawn
    ? marks.map((rect) => {
        const { left, top, width, height } = drawn.viewport.toViewRect(rect)
        const { width: w, height: h } = drawn.viewport
        // Places on the page, as shares of it.
        return {
          style: { left: `${(100 * left) / w}%`, top: `${(100 * top) / h}%`, width: `${(100 * width) / w}%`, height: `${(100 * height) / h}%` }
        }
      })
    : []
  const key = marks.length ? `${marks[0].x},${marks[0].y}` : ''
  useEffect(() => {
    // Braces: newer engines return a promise here, which is not a clean-up.
    first.current?.scrollIntoView({ block: 'nearest' })
  }, [drawn, key])

  return (
    <div className={styles.page}>
      <CanvasSheet canvas={drawn?.canvas ?? null} label={label} />
      {at.map((mark, i) => (
        <span key={i} ref={i === 0 ? first : undefined} className={styles.mark} data-tone={tone} data-mark style={mark.style} />
      ))}
    </div>
  )
}
