import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { prepare, redo, save, saveAs, undo } from '../doc/edit'
import { Declined } from '../doc/guard'
import { useSessions } from '../doc/session'
import { registry } from '../features/registry'
import { openAll, showTask } from '../features/show'
import { TASKS } from '../features/tasks'
import { showFind, showProperties } from '../panels/choice'
import type { Command } from '../ui/CommandPalette'
import { toast } from '../ui/Toast'
import { stepZoom } from '../view/state'
import { toolForKey } from '../view/tools'
import { requestClose } from './closing'
import { runJobCard } from './jobs'

// Overlays that commands, buttons and shortcuts all open.
export const useUi = create(() => ({ palette: false, appearance: false, print: null as string | null, ask: false }))

export const showPalette = (): void => useUi.setState({ palette: true })
export const showAppearance = (): void => useUi.setState({ appearance: true })
// Holds the document asked about, whatever comes to the front meanwhile.
export const showPrint = (): void => {
  const id = useSessions.getState().activeId
  if (!id) return
  void prepare(id)
    .then((ready) => ready && useUi.setState({ print: id }))
    .catch(report)
}
export const showHome = (): void => useSessions.setState({ activeId: null, task: 'read' })
export const toggleAsk = (): void => useUi.setState(({ ask }) => ({ ask: !ask }))
export { openAll }
export const showDocument = (id: string): void => useSessions.setState({ activeId: id })

const report = (error: unknown): void => {
  if (error instanceof Declined) return
  console.error(error)
  toast(error instanceof Error ? error.message : 'That did not work.', 'error')
}

export function openFiles(): void {
  void window.studio.openDialog().then(openAll).catch(report)
}

export function closeActive(): void {
  const { activeId } = useSessions.getState()
  if (activeId) void requestClose(activeId).catch(report)
}

// Undo, redo and saving, on the document in front.
const onActive = (act: (id: string) => Promise<unknown>) => (): void => {
  const { activeId } = useSessions.getState()
  if (activeId) void act(activeId).catch(report)
}
export const saveActive = onActive(save)
export const saveActiveAs = onActive(saveAs)
export const undoActive = onActive(undo)
export const redoActive = onActive(redo)

export function useCommands(): Command[] {
  const sessions = useSessions((s) => s.sessions)
  const activeId = useSessions((s) => s.activeId)
  return useMemo(
    () => [
      { id: 'open', title: 'Open file', keywords: ['pdf'], run: openFiles },
      // Only what can be done right now is listed.
      ...(activeId
        ? [
            { id: 'save', title: 'Save', keywords: ['write'], run: saveActive },
            { id: 'saveAs', title: 'Save as', keywords: ['copy', 'export'], run: saveActiveAs },
            { id: 'undo', title: 'Undo', run: undoActive },
            { id: 'redo', title: 'Redo', run: redoActive },
            { id: 'print', title: 'Print', keywords: ['printer'], run: showPrint },
            { id: 'find', title: 'Find in document', keywords: ['search'], run: showFind },
            { id: 'properties', title: 'Document properties', keywords: ['info', 'word count'], run: showProperties },
            { id: 'close', title: 'Close document', keywords: ['tab'], run: closeActive },
            { id: 'home', title: 'Go to Home', keywords: ['recent'], run: showHome }
          ]
        : []),
      ...TASKS.filter(({ id }) => {
        const task = registry.tasks.get(id)
        return (id === 'read' && activeId) || (task && (activeId || task.standalone))
      }).map(({ id, title }) => ({
        id: `task-${id}`,
        title: `${title} tools`,
        keywords: ['task'],
        run: () => showTask(id)
      })),
      ...registry.jobs.map((job) => ({
        id: `job-${job.id}`,
        title: job.title,
        keywords: [job.blurb],
        run: () => void runJobCard(job).catch(report)
      })),
      ...registry.commands
        .filter((command) => activeId || !command.needsDocument)
        .map(({ id, title, keywords, run }) => ({
          id,
          title,
          keywords,
          run: () => run(useSessions.getState().sessions.find((s) => s.id === useSessions.getState().activeId) ?? null)
        })),
      ...(registry.ask && activeId ? [{ id: 'ask', title: 'Ask about this document', keywords: ['ai', 'chat'], run: toggleAsk }] : []),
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

// Only a field that takes text has an undo of its own. A focused list does not.
const writing = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  !!target.closest('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable]')

const findInDocument = (): void => {
  if (useSessions.getState().activeId) showFind()
}

const shortcuts: Record<string, () => void> = {
  KeyS: saveActive,
  KeyZ: undoActive,
  KeyY: redoActive,
  KeyF: findInDocument,
  KeyO: openFiles,
  KeyP: showPrint,
  KeyW: closeActive,
  KeyK: showPalette
}

// With Shift held too.
const shiftShortcuts: Record<string, () => void> = {
  KeyS: saveActiveAs,
  KeyZ: redoActive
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
        const { sessions, activeId, task, update } = useSessions.getState()
        // The tools are Read's.
        if (task !== 'read') return
        const session = sessions.find((s) => s.id === activeId)
        // Reader view has no pages to use a tool on.
        if (session && !session.reader && !typing(event.target) && !dialogOpen()) update(session.id, { tool })
        return
      }
      if (!event.ctrlKey || event.altKey) return
      // The letter where the layout has one, else the key's position.
      const letter = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code
      const run = (event.shiftKey ? shiftShortcuts : shortcuts)[letter]
      // A field undoes its own typing.
      if (!run || ((letter === 'KeyZ' || letter === 'KeyY') && writing(event.target))) return
      // Ctrl+W must never reach the window.
      event.preventDefault()
      // Nothing happens behind an open dialog. One that is fading out is closed.
      if (!event.repeat && !dialogOpen()) run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
