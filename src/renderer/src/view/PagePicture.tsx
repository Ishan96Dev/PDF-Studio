import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import { chosenLayers } from './layers'
import styles from './PageView.module.css'
import { useView } from './state'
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
}

// The picture of one page, filling the box it is put in. The page view and the
// thumbnails both draw with this, each on its own canvas.
export function PagePicture({ sessionId, doc, number, scale, rotation }: Props) {
  const paper = useRef<HTMLDivElement>(null)
  const ratio = usePixelRatio()
  const layers = useView((s) => s.layers[sessionId] ?? 0)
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
      task = page.render({
        canvas,
        viewport,
        transform: [output, 0, 0, output, 0, 0],
        optionalContentConfigPromise: chosenLayers(doc)
      })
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
  }, [doc, number, scale, rotation, ratio, layers])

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
    <>
      <div ref={paper} className={styles.paper} data-paper />
      {failed && <p className={styles.failed}>This page couldn&apos;t be shown.</p>}
    </>
  )
}
