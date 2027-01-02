import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { OpenedFile } from '../../../shared/api'
import { useSessions } from '../doc/session'
import { showFind, showProperties } from '../panels/choice'
import type { Command } from '../ui/CommandPalette'
import { toast } from '../ui/Toast'
import { stepZoom } from '../view/state'
import { toolForKey } from '../view/tools'

// Overlays that commands, buttons and shortcuts all open.
export const useUi = create(() => ({ palette: false, appearance: false, print: null as string | null }))

export const showPalette = (): void => useUi.setState({ palette: true })
export const showAppearance = (): void => useUi.setState({ appearance: true })
// Holds the document asked about, whatever comes to the front meanwhile.
export const showPrint = (): void => useUi.setState({ print: useSessions.getState().activeId })
export const showHome = (): void => useSessions.setState({ activeId: null })
export const showDocument = (id: string): void => useSessions.setState({ activeId: id })

const report = (error: unknown): void => {
  console.error(error)
  toast(error instanceof Error ? error.message : 'That did not work.', 'error')
}

// One after another, so tabs appear in the order the files were given.
export async function openAll(files: OpenedFile[]): Promise<void> {
  for (const file of files) await useSessions.getState().open(file).catch(report)
}

export function openFiles(): void {
  void window.studio.openDialog().then(openAll).catch(report)
}

export function closeActive(): void {
  const { activeId, close } = useSessions.getState()
  if (activeId) close(activeId)
}

export function useCommands(): Command[] {
  const sessions = useSessions((s) => s.sessions)
  const activeId = useSessions((s) => s.activeId)
  return useMemo(
    () => [
      { id: 'open', title: 'Open file', keywords: ['pdf'], run: openFiles },
      // Only what can be done right now is listed.
      ...(activeId
        ? [
            { id: 'print', title: 'Print', keywords: ['printer'], run: showPrint },
            { id: 'find', title: 'Find in document', keywords: ['search'], run: showFind },
            { id: 'properties', title: 'Document properties', keywords: ['info', 'word count'], run: showProperties },
            { id: 'close', title: 'Close document', keywords: ['tab'], run: closeActive },
            { id: 'home', title: 'Go to Home', keywords: ['recent'], run: showHome }
          ]
        : []),
      { id: 'appearance', title: 'Appearance', keywords: ['theme', 'dark', 'light', 'colour'], run: showAppearance },
      ...sessions
        .filter((session) => session.id !== activeId)
        .map((session) => ({ id: session.id, title: `Show ${session.name}`, run: () => showDocument(session.id) }))
    ],
    [sessions, activeId]
  )
}

// Work only with a document open. By character, so any layout's keys will do.
const viewShortcuts: Record<string, (id: string) => void> = {
  '+': (id) => stepZoom(id, 1),
  '=': (id) => stepZoom(id, 1),
  '-': (id) => stepZoom(id, -1),
  '0': (id) => useSessions.getState().update(id, { zoom: 'fit-page' })
}

const dialogOpen = (): boolean => !!document.querySelector('[role="dialog"][data-state="open"]')

// A letter typed here, or used to pick from a menu, is not a shortcut.
const typing = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="listbox"]')

const findInDocument = (): void => {
  if (useSessions.getState().activeId) showFind()
}

const shortcuts: Record<string, () => void> = {
  KeyF: findInDocument,
  KeyO: openFiles,
  KeyP: showPrint,
  KeyW: closeActive,
  KeyK: showPalette
}

export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'F11') {
        // The development menu has its own F11, which would toggle it back.
        event.preventDefault()
        if (!event.repeat) void window.studio.toggleFullScreen()
        return
      }
      const view = event.ctrlKey && !event.altKey ? viewShortcuts[event.key] : undefined
      if (view) {
        event.preventDefault()
        const { activeId } = useSessions.getState()
        if (activeId && !dialogOpen()) view(activeId)
        return
      }
      const bare = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey
      const tool = bare ? toolForKey(event.key, event.code) : undefined
      if (tool) {
        const { sessions, activeId, update } = useSessions.getState()
        const session = sessions.find((s) => s.id === activeId)
        // Reader view has no pages to use a tool on.
        if (session && !session.reader && !typing(event.target) && !dialogOpen()) update(session.id, { tool })
        return
      }
      if (!event.ctrlKey || event.shiftKey || event.altKey) return
      // The letter where the layout has one, else the key's position.
      const letter = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code
      const run = shortcuts[letter]
      if (!run) return
      // Ctrl+W must never reach the window.
      event.preventDefault()
      // Nothing happens behind an open dialog. One that is fading out is closed.
      if (!event.repeat && !dialogOpen()) run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
