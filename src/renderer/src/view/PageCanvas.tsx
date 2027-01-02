import { TextLayer, type PDFDocumentProxy } from 'pdfjs-dist'
import { memo, useEffect, useRef, useState } from 'react'
import { TaskOverlay } from '../features/overlay'
import { FindLayer } from './FindLayer'
import { LinkLayer } from './LinkLayer'
import { PagePicture } from './PagePicture'
import styles from './PageView.module.css'

type Props = {
  sessionId: string
  doc: PDFDocumentProxy
  number: number
  // CSS pixels per point.
  scale: number
  // Turned by the user, on top of the page's own rotation.
  rotation: number
  left: number
  top: number
  width: number
  height: number
}

// One page: its picture, the text over it that can be selected, and its links.
export const PageCanvas = memo(function PageCanvas(props: Props) {
  const { sessionId, doc, number, scale, rotation, left, top, width, height } = props
  const text = useRef<HTMLDivElement>(null)
  // The text layer's elements, once they are all there.
  const [spans, setSpans] = useState<HTMLElement[] | null>(null)

  useEffect(() => {
    let layer: TextLayer | undefined
    let left = false
    const container = text.current!
    setSpans(null)
    void (async () => {
      const page = await doc.getPage(number)
      if (left) return
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })
      const { pageWidth, pageHeight } = viewport.rawDims as { pageWidth: number; pageHeight: number }
      // PDF.js sizes and places the text from this.
      const unit = viewport.width / (viewport.rotation % 180 ? pageHeight : pageWidth)
      container.style.setProperty('--total-scale-factor', String(unit))
      container.replaceChildren()
      layer = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport })
      await layer.render()
      if (!left) setSpans(layer.textDivs)
    })().catch((error) => {
      if (!left) console.error(error)
    })
    return () => {
      left = true
      layer?.cancel()
    }
  }, [doc, number, scale, rotation])

  return (
    <div
      className={styles.page}
      data-page={number}
      role="group"
      aria-label={`Page ${number}`}
      style={{ left, top, width, height }}
    >
      <PagePicture sessionId={sessionId} doc={doc} number={number} scale={scale} rotation={rotation} />
      <div ref={text} className={`textLayer ${styles.text}`} />
      <FindLayer sessionId={sessionId} number={number} spans={spans} />
      <LinkLayer sessionId={sessionId} doc={doc} number={number} rotation={rotation} />
      <TaskOverlay sessionId={sessionId} number={number} scale={scale} rotation={rotation} />
    </div>
  )
})
