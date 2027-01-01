import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import styles from './Workspace.module.css'

// The longer side in pixels: sharp on a large screen, bounded in memory.
const PIXELS = 1800

// The first page, standing in until the page view arrives.
export function Preview({ doc }: { doc: PDFDocumentProxy }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')

  useEffect(() => {
    let task: RenderTask | undefined
    let left = false
    void (async () => {
      try {
        const page = await doc.getPage(1)
        if (left) return
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: PIXELS / Math.max(size.width, size.height) })
        const target = canvas.current!
        target.width = Math.floor(viewport.width)
        target.height = Math.floor(viewport.height)
        task = page.render({ canvas: target, viewport })
        await task.promise
        setState('shown')
      } catch (error) {
        // Closing the tab cancels the drawing, which is not a fault.
        if (left) return
        console.error(error)
        setState('failed')
      }
    })()
    return () => {
      left = true
      task?.cancel()
    }
  }, [doc])

  return (
    <>
      <canvas ref={canvas} className={styles.page} data-state={state} role="img" aria-label="Preview of page 1" />
      {state === 'failed' && <p className={styles.note}>This page couldn&apos;t be shown.</p>}
    </>
  )
}
