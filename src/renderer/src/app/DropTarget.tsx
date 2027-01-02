import { FileDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { openAll } from './commands'
import styles from './DropTarget.module.css'

const hasFiles = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes('Files')

// The whole window takes dropped files; this shows that it will.
export function DropTarget() {
  const [over, setOver] = useState(false)

  useEffect(() => {
    // Enter and leave fire for every element crossed, so they are counted.
    let depth = 0
    const reset = (): void => {
      depth = 0
      setOver(false)
    }
    const handlers = {
      dragenter: (event: DragEvent) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        depth++
        setOver(true)
      },
      dragover: (event: DragEvent) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        event.dataTransfer!.dropEffect = 'copy'
        // A card that takes files itself is not covered over.
        setOver(!(event.target instanceof Element && event.target.closest('[data-drop-card]')))
      },
      dragleave: (event: DragEvent) => {
        if (hasFiles(event) && --depth <= 0) reset()
      },
      drop: (event: DragEvent) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        reset()
        void window.studio.openDropped([...event.dataTransfer!.files]).then(openAll).catch(console.error)
      }
    }
    for (const [type, handler] of Object.entries(handlers)) window.addEventListener(type, handler as EventListener)
    // Before anything takes the drop for itself and stops it there.
    window.addEventListener('drop', reset, true)
    return () => {
      for (const [type, handler] of Object.entries(handlers)) window.removeEventListener(type, handler as EventListener)
      window.removeEventListener('drop', reset, true)
    }
  }, [])

  if (!over) return null
  return (
    <div className={styles.overlay}>
      <div className={styles.frame}>
        <FileDown aria-hidden="true" />
        Drop PDFs to open
      </div>
    </div>
  )
}
