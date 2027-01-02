// The text last selected on a page. Clicking in the panel can clear the
// window's selection, so it is remembered here.
import { create } from 'zustand'
import { useSessions } from '../../doc/session'

export type Picked = { sessionId: string; revision: number; page: number; text: string }

export const useSelection = create<{ picked: Picked | null }>(() => ({ picked: null }))

export function watchSelection(): void {
  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    const element = node instanceof Element ? node : node?.parentElement
    const page = Number(element?.closest('[data-page]')?.getAttribute('data-page'))
    // A selection elsewhere, such as in an answer, changes nothing.
    if (!selection || !page) return
    const { sessions, activeId } = useSessions.getState()
    const session = sessions.find((s) => s.id === activeId)
    if (!session) return
    const text = selection.toString().trim()
    useSelection.setState({
      picked: text ? { sessionId: session.id, revision: session.revision, page, text } : null
    })
  })
}
