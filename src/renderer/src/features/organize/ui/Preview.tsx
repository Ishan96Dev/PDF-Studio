// A page as it would look, drawn a moment after the choices stop changing.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { renderPage, withDoc } from '../render'
import styles from './organize.module.css'

export function Preview({
  make,
  watch,
  page = 1,
  password,
  children
}: {
  // The bytes to show a page of.
  make: (signal: AbortSignal) => Promise<Uint8Array>
  // Made again when this changes.
  watch: string
  page?: number
  password?: string
  // Drawn over the page.
  children?: ReactNode
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    const stop = new AbortController()
    const timer = setTimeout(() => {
      void make(stop.signal)
        .then((bytes) =>
          withDoc(bytes, password, async (doc) => {
            const drawn = await renderPage(doc, page, 1)
            const target = canvas.current
            if (stop.signal.aborted || !target) return
            target.width = drawn.canvas.width
            target.height = drawn.canvas.height
            target.getContext('2d')!.drawImage(drawn.canvas, 0, 0)
            setProblem('')
          })
        )
        .catch((error) => !stop.signal.aborted && setProblem((error as Error).message))
    }, 250)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
    // `watch` stands for what `make` reads.
  }, [watch, page, password])

  return (
    <>
      <div className={styles.preview}>
        <div className={styles.sheet}>
          <canvas ref={canvas} role="img" aria-label="Preview" />
          {children}
        </div>
      </div>
      {problem && (
        <span className={styles.error} role="alert">
          {problem}
        </span>
      )}
    </>
  )
}
