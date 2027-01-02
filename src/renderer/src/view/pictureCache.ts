// Pictures of pages that have left the screen, kept for open documents. A view
// that comes back (another tab and back, a task, a panel reopened) shows the
// picture at once, and not blank paper while the page is drawn again.
import { useSessions } from '../doc/session'

type Kept = { canvas: HTMLCanvasElement; sessionId: string; number: number; rotation: number; scale: number }

// About 128 MB of pixels; the longest unused go first.
const MOST = 32 * 1024 * 1024

let kept: Kept[] = []

export const free = (canvas: HTMLCanvasElement | null | undefined): void => {
  if (canvas) canvas.width = canvas.height = 0
}

export function keepPicture(picture: Kept): void {
  // A closed document gives its memory straight back.
  if (!useSessions.getState().sessions.some((s) => s.id === picture.sessionId)) return free(picture.canvas)
  kept.push(picture)
  let pixels = kept.reduce((sum, k) => sum + k.canvas.width * k.canvas.height, 0)
  while (pixels > MOST) {
    const { canvas } = kept.shift()!
    pixels -= canvas.width * canvas.height
    free(canvas)
  }
}

// The kept picture of this page nearest the size wanted, which is then no longer
// kept. One far from that size, such as a thumbnail for a page, is left.
export function takePicture(sessionId: string, number: number, rotation: number, scale: number): HTMLCanvasElement | undefined {
  const off = (k: Kept): number => Math.abs(Math.log2(k.scale / scale))
  let best: Kept | undefined
  for (const k of kept) {
    if (k.sessionId !== sessionId || k.number !== number || k.rotation !== rotation || off(k) > 1) continue
    if (!best || off(k) <= off(best)) best = k
  }
  if (best) kept.splice(kept.indexOf(best), 1)
  return best?.canvas
}

useSessions.subscribe(({ sessions }, before) => {
  if (sessions.length >= before.sessions.length) return
  const open = new Set(sessions.map((s) => s.id))
  kept = kept.filter((k) => open.has(k.sessionId) || void free(k.canvas))
})
