import { lazy, Suspense, useEffect, useState } from 'react'
import { pending } from '../doc/checks'
import { useSessions } from '../doc/session'
import '../features'
import { useProtect } from '../features/protect/store'
import { registry } from '../features/registry'
import { CommandPalette, Toaster, toast, TooltipLayer } from '../ui'
import { AppearanceDialog } from './AppearanceDialog'
import { BusyDialog } from './busy'
import { requestWindowClose } from './closing'
import { openAll, useCommands, useShortcuts, useUi } from './commands'
import { ConfirmDialog } from './confirm'
import { DropTarget } from './DropTarget'
import { Home } from './Home'
import { Loading } from './Loading'
import { PasswordDialog } from './PasswordDialog'
import { PrintDialog } from './PrintDialog'
import { TabBar } from './TabBar'
import { TitleBar } from './TitleBar'
import { Workspace } from './Workspace'

// The control gallery is a development aid: Ctrl+Shift+G, never shipped.
const Gallery = import.meta.env.DEV ? lazy(() => import('./Gallery').then((m) => ({ default: m.Gallery }))) : null

// Files the OS asked to open, and those that could not be.
function useOpenedByMain(): void {
  useEffect(() => {
    // Failures first, so none wait while the files are being taken. This
    // listener must not throw: the files of the same batch come after it.
    const stopErrors = window.studio.onOpenErrors((errors) => {
      try {
        errors.forEach((error) => toast(error.message, 'error'))
      } catch (error) {
        console.error(error)
      }
    })
    const stopFiles = window.studio.onOpenFiles((files) => void openAll(files))
    return () => {
      stopErrors()
      stopFiles()
    }
  }, [])
}

// The main process asks before closing a window that has unsaved changes.
function useUnsaved(): void {
  useEffect(() => {
    let told = false
    const tell = (): void => {
      const unsaved = useSessions.getState().sessions.some((session) => session.dirty || pending(session.id))
      if (unsaved !== told) void window.studio.setUnsaved((told = unsaved)).catch(console.error)
    }
    const stops = [useSessions.subscribe(tell), useProtect.subscribe(tell)]
    const stopAsking = window.studio.onCloseRequest(() => void requestWindowClose().catch(console.error))
    // For the end to end tests; never in the installed app.
    if (window.studio.testing) void import('./testing').catch(console.error)
    return () => {
      stops.forEach((stop) => stop())
      stopAsking()
    }
  }, [])
}

// So that the arrow and page keys scroll Home without a click first.
const takeKeys = (element: HTMLElement | null): void => {
  if (element && document.activeElement === document.body) element.focus({ preventScroll: true })
}

export function App() {
  const [gallery, setGallery] = useState(false)
  const hasDocuments = useSessions((s) => s.sessions.length > 0)
  const active = useSessions((s) => s.sessions.find((session) => session.id === s.activeId))
  const palette = useUi((s) => s.palette)
  const commands = useCommands()
  useShortcuts()
  useOpenedByMain()
  useUnsaved()
  // A task that works with no document stays on show without one.
  const standalone = useSessions((s) => registry.tasks.get(s.task)?.standalone === true)

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const toggle = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyG') setGallery((shown) => !shown)
    }
    window.addEventListener('keydown', toggle)
    return () => window.removeEventListener('keydown', toggle)
  }, [])

  return (
    <div className="app">
      <TitleBar />
      <div className="content">
        {Gallery && gallery ? (
          <main className="canvas">
            <Suspense>
              <Gallery />
            </Suspense>
          </main>
        ) : (
          <>
            {hasDocuments && <TabBar />}
            {active || standalone ? (
              <Workspace session={active ?? null} />
            ) : (
              <main className="canvas" tabIndex={-1} ref={takeKeys}>
                <Home />
              </main>
            )}
          </>
        )}
      </div>
      <DropTarget />
      <Loading />
      <CommandPalette open={palette} onClose={() => useUi.setState({ palette: false })} commands={commands} />
      <AppearanceDialog />
      <PasswordDialog />
      <PrintDialog />
      <ConfirmDialog />
      <BusyDialog />
      {registry.dialogs.map((Dialog, i) => (
        <Dialog key={i} />
      ))}
      <Toaster />
      <TooltipLayer />
    </div>
  )
}
