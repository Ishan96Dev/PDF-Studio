import { lazy, Suspense, useEffect, useState } from 'react'
import { Toaster } from '../ui'
import { TitleBar } from './TitleBar'

// The control gallery is a development aid: Ctrl+Shift+G, never shipped.
const Gallery = import.meta.env.DEV ? lazy(() => import('./Gallery').then((m) => ({ default: m.Gallery }))) : null

export function App() {
  const [gallery, setGallery] = useState(false)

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
      <main className="canvas">
        {Gallery && gallery && (
          <Suspense>
            <Gallery />
          </Suspense>
        )}
      </main>
      <Toaster />
    </div>
  )
}
