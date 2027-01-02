// What a task draws over a page, and how to get between the screen and the page.
import type { PageViewport } from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import { useSessions, type Session } from '../doc/session'
import { registry } from './registry'
import styles from './overlay.module.css'

// A place on a page in the PDF's own points: from the bottom left of the page as
// the file has it, not as it is turned on screen. This is what pdf-lib draws in.
export type PdfRect = { x: number; y: number; w: number; h: number }
// A place in CSS pixels from the top left of the page on screen.
export type ViewRect = { left: number; top: number; width: number; height: number }

export type Geometry = {
  // CSS pixels of the page on screen.
  width: number
  height: number
  // CSS pixels in a point.
  scale: number
  // How the page is turned on screen: its own turn and the user's.
  rotation: number
  toPdf(left: number, top: number): [x: number, y: number]
  toView(x: number, y: number): [left: number, top: number]
  toPdfRect(rect: ViewRect): PdfRect
  toViewRect(rect: PdfRect): ViewRect
}

type Viewport = Pick<
  PageViewport,
  'width' | 'height' | 'scale' | 'rotation' | 'convertToPdfPoint' | 'convertToViewportPoint'
>

const box = (a: number[], b: number[]) => ({
  x: Math.min(a[0], b[0]),
  y: Math.min(a[1], b[1]),
  w: Math.abs(b[0] - a[0]),
  h: Math.abs(b[1] - a[1])
})

export function pageGeometry(viewport: Viewport): Geometry {
  const toPdf = (left: number, top: number) => viewport.convertToPdfPoint(left, top) as [number, number]
  const toView = (x: number, y: number) => viewport.convertToViewportPoint(x, y) as [number, number]
  return {
    width: viewport.width,
    height: viewport.height,
    scale: viewport.scale,
    rotation: viewport.rotation,
    toPdf,
    toView,
    toPdfRect: ({ left, top, width, height }) => box(toPdf(left, top), toPdf(left + width, top + height)),
    toViewRect: ({ x, y, w, h }) => {
      const r = box(toView(x, y), toView(x + w, y + h))
      return { left: r.x, top: r.y, width: r.w, height: r.h }
    }
  }
}

export type PageOverlayProps = Geometry & {
  session: Session
  // From 1.
  page: number
  // Where a pointer event is, in PDF points.
  fromClient(clientX: number, clientY: number): [x: number, y: number]
  // The parts of the selected text that are on this page, in PDF points.
  selectionRects(): PdfRect[]
}

export function TaskOverlay({
  sessionId,
  number,
  scale,
  rotation
}: {
  sessionId: string
  number: number
  scale: number
  // Turned by the user, on top of the page's own rotation.
  rotation: number
}) {
  const task = useSessions((s) => s.task)
  const session = useSessions((s) => s.sessions.find((x) => x.id === sessionId))
  const Overlay = registry.tasks.get(task)?.Overlay
  const host = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState<Geometry | null>(null)
  const doc = session?.doc

  useEffect(() => {
    if (!Overlay || !doc) return
    let left = false
    doc
      .getPage(number)
      .then((page) => {
        if (left) return
        setGeometry(pageGeometry(page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })))
      })
      .catch((error) => !left && console.error(error))
    return () => void (left = true)
  }, [Overlay, doc, number, scale, rotation])

  if (!Overlay || !session || !geometry) return null

  const fromClient = (clientX: number, clientY: number): [number, number] => {
    const at = host.current!.getBoundingClientRect()
    return geometry.toPdf(clientX - at.left, clientY - at.top)
  }
  const selectionRects = (): PdfRect[] => {
    const selection = window.getSelection()
    const text = host.current?.parentElement?.querySelector('.textLayer')
    if (!selection?.rangeCount || selection.isCollapsed || !text) return []
    const at = host.current!.getBoundingClientRect()
    const rects: PdfRect[] = []
    const range = selection.getRangeAt(0)
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
    // Text by text, so that no box of a whole element is taken.
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!range.intersectsNode(node)) continue
      const part = document.createRange()
      part.setStart(node, node === range.startContainer ? range.startOffset : 0)
      part.setEnd(node, node === range.endContainer ? range.endOffset : node.length)
      for (const r of part.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue
        rects.push(
          geometry.toPdfRect({ left: r.left - at.left, top: r.top - at.top, width: r.width, height: r.height })
        )
      }
    }
    return rects
  }

  return (
    <div ref={host} className={styles.overlay} data-overlay>
      <Overlay {...geometry} session={session} page={number} fromClient={fromClient} selectionRects={selectionRects} />
    </div>
  )
}
