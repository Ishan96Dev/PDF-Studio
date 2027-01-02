import { lazy, Suspense, useEffect, useState } from 'react'
import { useSessions } from '../doc/session'
import { CommandPalette, Toaster, toast } from '../ui'
import { AppearanceDialog } from './AppearanceDialog'
import { openAll, useCommands, useShortcuts, useUi } from './commands'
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

export function App() {
  const [gallery, setGallery] = useState(false)
  const hasDocuments = useSessions((s) => s.sessions.length > 0)
  const active = useSessions((s) => s.sessions.find((session) => session.id === s.activeId))
  const palette = useUi((s) => s.palette)
  const commands = useCommands()
  useShortcuts()
  useOpenedByMain()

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
            {active ? (
              <Workspace session={active} />
            ) : (
              <main className="canvas">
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
      <Toaster />
    </div>
  )
}
