// The keyboard on the pages: focus, scrolling from elsewhere, select all and copy.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useState } from 'react'
import { useSessions } from '../doc/session'
import { readPages } from '../read/text'
import { toast } from '../ui/Toast'
import { endOf, pageOfNode, selectedText, type End } from './copy'
import { stepPage } from './state'

const LINE = 40

const region = (): HTMLElement | null => document.querySelector('[role="region"][aria-label="Pages"]')
const dialogOpen = (): boolean => !!document.querySelector('[role="dialog"][data-state="open"]')
const inField = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest('input, textarea, select, [contenteditable], [role="dialog"]')

// So that the keys scroll the pages as soon as a document is in front.
export function useFocusPages(): void {
  useEffect(() => {
    const active = document.activeElement
    // Arrowing along the tabs keeps the tabs.
    if (inField(active) || dialogOpen() || active?.matches('[role="tab"]:focus-visible')) return
    region()?.focus({ preventScroll: true })
  }, [])
}

// Scroll keys pressed with nothing, or a toolbar, focused go to the pages.
export function useScrollKeys(sessionId: string): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
      const target = event.target as Element
      const loose = target === document.body
      if (!loose && !target.closest?.('[role="toolbar"], header, footer')) return
      // On a button, Space presses it.
      if (inField(target) || dialogOpen() || (event.key === ' ' && !loose)) return
      const pages = region()
      if (!pages) return
      const page = pages.clientHeight * 0.9
      const down: Record<string, number> = {
        ArrowDown: LINE,
        ArrowUp: -LINE,
        PageDown: page,
        PageUp: -page,
        ' ': event.shiftKey ? -page : page,
        Home: -pages.scrollHeight,
        End: pages.scrollHeight
      }
      const by = down[event.key]
      if (by === undefined) return
      event.preventDefault()
      pages.focus({ preventScroll: true })
      const atEnd = by > 0 ? pages.scrollTop + pages.clientHeight >= pages.scrollHeight - 1 : pages.scrollTop <= 0
      const session = useSessions.getState().sessions.find((s) => s.id === sessionId)
      // With one page at a time, the end of a page leads to the next.
      if (atEnd && session?.layout === 'single' && !session.reader) stepPage(sessionId, by > 0 ? 1 : -1)
      else pages.scrollTop += by
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sessionId])
}

// Ctrl+A means the document, and a copy across pages is complete.
export function useCopyText(doc: PDFDocumentProxy): void {
  useEffect(() => {
    let all = false
    const stop = new AbortController()

    const copy = async (ends?: [End, End]): Promise<void> => {
      try {
        const texts = (await readPages(doc, stop.signal)).map((page) => page.text)
        await window.studio.copyText(ends ? selectedText(texts, ...ends) : texts.join('\n'))
        toast('Text copied', 'success')
      } catch (error) {
        if (stop.signal.aborted) return
        console.error(error)
        toast("The text couldn't be copied.", 'error')
      }
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') all = false
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.code !== 'KeyA') return
      if (inField(event.target) && !(event.target as Element).closest('[role="dialog"]')) return
      // Never the buttons and labels around the pages.
      if ((event.target as Element).closest?.('input, textarea, [contenteditable]')) return
      event.preventDefault()
      const pages = region()
      if (!pages || dialogOpen()) return
      window.getSelection()?.selectAllChildren(pages.firstElementChild!)
      all = true
    }
    // A new choice with the mouse replaces "all".
    const onPointerDown = (): void => void (all = false)

    const onCopy = (event: ClipboardEvent): void => {
      if (inField(event.target)) return
      if (all) {
        event.preventDefault()
        void copy()
        return
      }
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return
      const range = selection.getRangeAt(0)
      const from = endOf(range.startContainer, range.startOffset, false)
      const to = endOf(range.endContainer, range.endOffset, true)
      // Within one page, the browser's own copy is right.
      if (!from || !to || from.page === to.page) return
      event.preventDefault()
      void copy([from, to])
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('copy', onCopy)
    return () => {
      stop.abort()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('copy', onCopy)
    }
  }, [doc])
}

// The pages the selection starts and ends on, which are kept in the document
// while it lasts: a selection cannot start in a page that is gone.
export function useSelectedPages(): number[] {
  const [held, setHeld] = useState<number[]>([])
  useEffect(() => {
    const onChange = (): void => {
      const selection = window.getSelection()
      const ends =
        selection && !selection.isCollapsed
          ? [pageOfNode(selection.anchorNode), pageOfNode(selection.focusNode)]
          : []
      setHeld((old) => {
        // An end between pages for a moment keeps what it had.
        const next = ends.map((page, i) => page ?? old[i]).filter((page) => page !== undefined)
        return next.join() === old.join() ? old : next
      })
    }
    document.addEventListener('selectionchange', onChange)
    return () => document.removeEventListener('selectionchange', onChange)
  }, [])
  return held
}
