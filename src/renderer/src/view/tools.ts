import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Session } from '../doc/session'
import { toast } from '../ui/Toast'
import type { Size } from './layout'

export type Tool = Session['tool']
type Point = { x: number; y: number }
type Rect = { x: number; y: number; w: number; h: number }

// A shorter drag is a slip of the hand, not a choice of area.
const LEAST = 4

// The area between two points, kept inside the bounds.
export function rectFromDrag(a: Point, b: Point, bounds: Size): Rect | null {
  const within = (value: number, most: number): number => Math.min(most, Math.max(0, value))
  const x = within(Math.min(a.x, b.x), bounds.w)
  const y = within(Math.min(a.y, b.y), bounds.h)
  const w = within(Math.max(a.x, b.x), bounds.w) - x
  const h = within(Math.max(a.y, b.y), bounds.h) - y
  return w < LEAST || h < LEAST ? null : { x, y, w, h }
}

const KEYS: Record<string, Tool> = { v: 'select', h: 'hand', s: 'snapshot' }

// The letter where the layout has one, else the key's position.
export function toolForKey(key: string, code: string): Tool | undefined {
  const letter = /^[a-z]$/i.test(key) ? key : /^Key[A-Z]$/.test(code) ? code.slice(3) : ''
  return KEYS[letter.toLowerCase()]
}

// Copies part of a page's picture, at the resolution it was drawn at. The page's
// own colours are copied, also when night paper shows them inverted.
async function copyArea(page: HTMLElement, rect: Rect): Promise<void> {
  const picture = page.querySelector<HTMLCanvasElement>('[data-paper] canvas')
  if (!picture) return toast('This page is still being drawn.')
  const shown = page.getBoundingClientRect()
  const across = picture.width / shown.width
  const down = picture.height / shown.height
  const cut = document.createElement('canvas')
  cut.width = Math.max(1, Math.round(rect.w * across))
  cut.height = Math.max(1, Math.round(rect.h * down))
  try {
    const context = cut.getContext('2d')!
    context.drawImage(picture, rect.x * across, rect.y * down, rect.w * across, rect.h * down, 0, 0, cut.width, cut.height)
    const blob = await new Promise<Blob | null>((resolve) => cut.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The picture could not be encoded')
    await window.studio.copyImage(new Uint8Array(await blob.arrayBuffer()))
    toast('Picture copied', 'success')
  } catch (error) {
    console.error(error)
    toast("The picture couldn't be copied.", 'error')
  } finally {
    // Gives the memory back at once.
    cut.width = cut.height = 0
  }
}

type Drag =
  | { tool: 'hand'; x: number; y: number; left: number; top: number }
  | { tool: 'snapshot'; page: HTMLElement; from: Point }

// A point of the window as a point of the page.
function pointIn(page: HTMLElement, event: PointerEvent): Point {
  const box = page.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function areaOf(drag: Extract<Drag, { tool: 'snapshot' }>, event: PointerEvent): Rect | null {
  // The page may have scrolled out of view and gone.
  if (!drag.page.isConnected) return null
  const box = drag.page.getBoundingClientRect()
  return rectFromDrag(drag.from, pointIn(drag.page, event), { w: box.width, h: box.height })
}

// What dragging on the pages does with the hand and picture tools. Selecting
// text is the browser's own. A change of tool or scale gives up a drag.
export function useTools(tool: Tool, scale: number) {
  const drag = useRef<Drag | null>(null)
  // The area being chosen, placed within the sheet the pages are on.
  const [selection, setSelection] = useState<{ left: number; top: number; width: number; height: number } | null>(null)

  const stop = (): void => {
    drag.current = null
    setSelection(null)
  }

  useEffect(() => stop, [tool, scale])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') stop()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const onPointerDown = (event: PointerEvent<HTMLElement>): void => {
    if (tool === 'select' || event.button !== 0) return
    const scroller = event.currentTarget
    const box = scroller.getBoundingClientRect()
    // The scrollbars stay themselves.
    if (event.clientX >= box.left + scroller.clientWidth || event.clientY >= box.top + scroller.clientHeight) return
    const target = event.target as Element
    if (tool === 'hand') {
      // A link is still there to click.
      if (target.closest('[data-link]')) return
      const { scrollLeft: left, scrollTop: top } = scroller
      drag.current = { tool, x: event.clientX, y: event.clientY, left, top }
    } else {
      const page = target.closest<HTMLElement>('[data-page]')
      if (!page) return
      drag.current = { tool, page, from: pointIn(page, event) }
    }
    event.preventDefault()
    scroller.focus({ preventScroll: true })
    scroller.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>): void => {
    const from = drag.current
    if (!from) return
    if (from.tool === 'hand') {
      event.currentTarget.scrollLeft = from.left - (event.clientX - from.x)
      event.currentTarget.scrollTop = from.top - (event.clientY - from.y)
      return
    }
    const area = areaOf(from, event)
    setSelection(
      area && { left: from.page.offsetLeft + area.x, top: from.page.offsetTop + area.y, width: area.w, height: area.h }
    )
  }

  const onPointerUp = (event: PointerEvent<HTMLElement>): void => {
    const from = drag.current
    stop()
    if (from?.tool !== 'snapshot') return
    const area = areaOf(from, event)
    if (area) void copyArea(from.page, area)
  }

  return {
    selection,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: stop, onLostPointerCapture: stop }
  }
}
