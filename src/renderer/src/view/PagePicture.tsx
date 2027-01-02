import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { chosenLayers } from './layers'
import { free, keepPicture, takePicture } from './pictureCache'
import styles from './PageView.module.css'
import { useView } from './state'
import { outputScale } from './zoom'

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

  // What is on show, for when it leaves the screen.
  const shown = useRef({ rotation, scale })

  // A page seen before is there from the first frame.
  useLayoutEffect(() => {
    const canvas = takePicture(sessionId, number, rotation, scale)
    if (!canvas) return
    shown.current = { rotation, scale }
    paper.current!.replaceChildren(canvas)
    // Only on arrival; later changes are drawn over what is there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The old picture stays, stretched, until the new one is ready.
  useEffect(() => {
    let task: RenderTask | undefined
    let left = false
    // It has been on show, and may since have left the screen and be kept.
    let placed = false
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
      placed = true
      shown.current = { rotation, scale }
      free(old)
      setFailed(false)
    })()
      .catch((error) => {
        // A newer drawing or a closed tab cancels this one, which is not a fault.
        if (left) return
        console.error(error)
        setFailed(true)
      })
      // One that was cancelled or failed is never shown, and is emptied.
      .finally(() => placed || free(canvas))
    return () => {
      left = true
      task?.cancel()
    }
  }, [doc, number, scale, rotation, ratio, layers])

  // Leaving the view gives up the picture, and what PDF.js keeps to draw it
  // again. Declared after the drawing, so that is cancelled first. The picture
  // goes only when the element does: when an edit brings a new document, the old
  // one stays on screen until the new one is drawn.
  useLayoutEffect(() => {
    const host = paper.current!
    return () => {
      const canvas = host.querySelector('canvas')
      if (!canvas) return
      canvas.remove()
      keepPicture({ canvas, sessionId, number, ...shown.current })
    }
  }, [sessionId, number])

  useEffect(() => {
    return () => {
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
