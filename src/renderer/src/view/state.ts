import { create } from 'zustand'
import { useSessions, type Session } from '../doc/session'
import type { Unit } from './ruler'
import { nextZoom } from './zoom'

// What the Read view shows that is not part of a document.
export const useView = create(() => ({
  // The zoom each document is drawn at, which a fit works out.
  zoom: {} as Record<string, number>,
  // Counts the jumps asked for, so jumping to the current page still scrolls.
  jumps: {} as Record<string, number>,
  // Counts the layer changes of each document, so that it is drawn again.
  layers: {} as Record<string, number>,
  rulers: true,
  unit: 'in' as Unit,
  // A link waiting for the user's yes. The address stays while the dialog closes.
  link: { url: '', open: false }
}))

const find = (id: string): Session | undefined => useSessions.getState().sessions.find((s) => s.id === id)

export function scrollToPage(sessionId: string, page: number): void {
  const session = find(sessionId)
  if (!session || !Number.isFinite(page)) return
  const to = Math.min(session.doc.numPages, Math.max(1, Math.round(page)))
  useSessions.getState().update(sessionId, { page: to })
  useView.setState(({ jumps }) => ({ jumps: { ...jumps, [sessionId]: (jumps[sessionId] ?? 0) + 1 } }))
}

// One page back or on; in two pages, one pair.
export function stepPage(sessionId: string, direction: 1 | -1): void {
  const session = find(sessionId)
  if (!session) return
  const pair = session.layout === 'two' && !session.reader
  const from = pair ? session.page - ((session.page - 1) % 2) : session.page
  scrollToPage(sessionId, from + direction * (pair ? 2 : 1))
}

export function stepZoom(sessionId: string, direction: 1 | -1): void {
  // A chosen zoom is read from the session; only a fit has to be looked up, and
  // that lags a change by a moment.
  const chosen = find(sessionId)?.zoom
  const zoom = nextZoom(typeof chosen === 'number' ? chosen : (useView.getState().zoom[sessionId] ?? 1), direction)
  useSessions.getState().update(sessionId, { zoom })
}
