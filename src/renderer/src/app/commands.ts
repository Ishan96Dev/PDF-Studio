import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { OpenedFile } from '../../../shared/api'
import { useSessions } from '../doc/session'
import type { Command } from '../ui/CommandPalette'
import { toast } from '../ui/Toast'

// Overlays that commands, buttons and shortcuts all open.
export const useUi = create(() => ({ palette: false, appearance: false }))

export const showPalette = (): void => useUi.setState({ palette: true })
export const showAppearance = (): void => useUi.setState({ appearance: true })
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

const shortcuts: Record<string, () => void> = { KeyO: openFiles, KeyW: closeActive, KeyK: showPalette }

export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || event.shiftKey || event.altKey) return
      // The letter where the layout has one, else the key's position.
      const letter = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code
      const run = shortcuts[letter]
      if (!run) return
      // Ctrl+W must never reach the window.
      event.preventDefault()
      // Nothing happens behind an open dialog. One that is fading out is closed.
      if (!event.repeat && !document.querySelector('[role="dialog"][data-state="open"]')) run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
