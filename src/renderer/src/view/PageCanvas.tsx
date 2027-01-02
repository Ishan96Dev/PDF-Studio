import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
import { memo, useEffect, useRef, useState } from 'react'
import { LinkLayer } from './LinkLayer'
import styles from './PageView.module.css'
import { outputScale } from './zoom'

// A canvas keeps its memory until it is collected, unless it is emptied.
const free = (canvas: HTMLCanvasElement | null | undefined): void => {
  if (canvas) canvas.width = canvas.height = 0
}

// The screen's pixels per CSS pixel; it changes when the window changes screen.
function usePixelRatio(): number {
  const [ratio, setRatio] = useState(window.devicePixelRatio)
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${ratio}dppx)`)
    const follow = (): void => setRatio(window.devicePixelRatio)
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [ratio])
  return ratio
}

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
  const paper = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const ratio = usePixelRatio()
  const [failed, setFailed] = useState(false)
  // Settles when the latest drawing is over, however it ended.
  const drawing = useRef<Promise<unknown>>(Promise.resolve())

  // The old picture stays, stretched, until the new one is ready.
  useEffect(() => {
    let task: RenderTask | undefined
    let left = false
    let canvas: HTMLCanvasElement | undefined
    const host = paper.current!
    drawing.current = (async () => {
      const page = await doc.getPage(number)
      if (left) return
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })
      const output = outputScale(viewport.width, viewport.height, ratio)
      canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width * output))
      canvas.height = Math.max(1, Math.floor(viewport.height * output))
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', `Page ${number}`)
      task = page.render({ canvas, viewport, transform: [output, 0, 0, output, 0, 0] })
      await task.promise
      if (left) return
      const old = host.querySelector('canvas')
      host.replaceChildren(canvas)
      free(old)
      setFailed(false)
    })()
      .catch((error) => {
        // A newer drawing or a closed tab cancels this one, which is not a fault.
        if (left) return
        console.error(error)
        setFailed(true)
      })
      // One that was cancelled or failed is never shown.
      .finally(() => canvas?.parentNode !== host && free(canvas))
    return () => {
      left = true
      task?.cancel()
    }
  }, [doc, number, scale, rotation, ratio])

  useEffect(() => {
    let layer: TextLayer | undefined
    let left = false
    const container = text.current!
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
    })().catch((error) => {
      if (!left) console.error(error)
    })
    return () => {
      left = true
      layer?.cancel()
    }
  }, [doc, number, scale, rotation])

  // Leaving the view gives the memory back: the picture, and what PDF.js keeps
  // to draw it again. Declared after the drawing, so that is cancelled first.
  useEffect(() => {
    const host = paper.current!
    return () => {
      free(host.querySelector('canvas'))
      void drawing.current
        .then(async () => (await doc.getPage(number)).cleanup())
        // A closed document has already let everything go.
        .catch(() => {})
    }
  }, [doc, number])

  return (
    <div
      className={styles.page}
      data-page={number}
      role="group"
      aria-label={`Page ${number}`}
      style={{ left, top, width, height }}
    >
      <div ref={paper} className={styles.paper} data-paper />
      <div ref={text} className={`textLayer ${styles.text}`} />
      <LinkLayer sessionId={sessionId} doc={doc} number={number} rotation={rotation} />
      {failed && <p className={styles.failed}>This page couldn&apos;t be shown.</p>}
    </div>
  )
})
