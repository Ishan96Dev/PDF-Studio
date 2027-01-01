import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useState } from 'react'
import { safeLink } from '../../../shared/links'
import styles from './PageView.module.css'
import { scrollToPage, useView } from './state'

// A page with more than this is not a page anyone reads.
const MOST = 500

type Link = { left: number; top: number; width: number; height: number; url?: string; page?: number }

// The page a destination inside the file points at.
async function pageOf(doc: PDFDocumentProxy, dest: unknown): Promise<number | undefined> {
  try {
    const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    if (!Array.isArray(target)) return
    const [ref] = target
    const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref)
    if (index >= 0 && index < doc.numPages) return index + 1
  } catch {
    // A broken destination is not a link.
  }
}

// Places are fractions of the page, so they hold at any zoom.
async function linksOf(doc: PDFDocumentProxy, number: number, rotation: number): Promise<Link[]> {
  const page = await doc.getPage(number)
  const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 })
  const annotations = (await page.getAnnotations()).filter((a) => a.subtype === 'Link').slice(0, MOST)
  const links = await Promise.all(
    annotations.map(async (annotation): Promise<Link | null> => {
      // Nothing else an annotation can ask for is ever done: no scripts, no
      // files, no other programs.
      const url = safeLink(annotation.url) ?? undefined
      const target = !url && annotation.dest ? await pageOf(doc, annotation.dest) : undefined
      if (!url && !target) return null
      const [x1, y1, x2, y2] = annotation.rect as number[]
      const [ax, ay] = viewport.convertToViewportPoint(x1, y1)
      const [bx, by] = viewport.convertToViewportPoint(x2, y2)
      return {
        left: Math.min(ax, bx) / viewport.width,
        top: Math.min(ay, by) / viewport.height,
        width: Math.abs(bx - ax) / viewport.width,
        height: Math.abs(by - ay) / viewport.height,
        url,
        page: target
      }
    })
  )
  return links.filter((link) => link !== null)
}

const percent = (fraction: number): string => `${fraction * 100}%`

export function LinkLayer({
  sessionId,
  doc,
  number,
  rotation
}: {
  sessionId: string
  doc: PDFDocumentProxy
  number: number
  rotation: number
}) {
  const [links, setLinks] = useState<Link[]>([])
  useEffect(() => {
    let left = false
    linksOf(doc, number, rotation)
      .then((found) => !left && setLinks(found))
      .catch((error) => !left && console.error(error))
    return () => void (left = true)
  }, [doc, number, rotation])

  return links.map((link, i) => {
    const label = link.url ? `Link to ${link.url}` : `Link to page ${link.page}`
    return (
      <button
        key={i}
        type="button"
        data-link
        className={styles.link}
        aria-label={label}
        title={label}
        style={{
          left: percent(link.left),
          top: percent(link.top),
          width: percent(link.width),
          height: percent(link.height)
        }}
        onClick={() => {
          if (link.url) useView.setState({ link: { url: link.url, open: true } })
          else scrollToPage(sessionId, link.page!)
        }}
      />
    )
  })
}
