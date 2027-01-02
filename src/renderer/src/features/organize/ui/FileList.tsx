// Files in an order that can be changed by dragging, the keyboard or the buttons.
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { IconButton } from '../../../ui'
import styles from './organize.module.css'

const DRAG = 'application/x-pdfstudio-row'

export function FileList({
  names,
  onMove,
  onRemove,
  extra
}: {
  names: string[]
  onMove: (from: number, to: number) => void
  onRemove: (index: number) => void
  // Shown on a row, after the name.
  extra?: (index: number) => ReactNode
}) {
  const [over, setOver] = useState<number | null>(null)
  return (
    <ol className={styles.list} aria-label="Files, in order">
      {names.map((name, i) => (
        <li
          key={`${i}-${name}`}
          className={styles.item}
          tabIndex={0}
          draggable
          data-over={over === i || undefined}
          onKeyDown={(event) => {
            const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
            if (!event.altKey || !by || i + by < 0 || i + by >= names.length) return
            event.preventDefault()
            onMove(i, i + by)
          }}
          onDragStart={(event) => event.dataTransfer.setData(DRAG, String(i))}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(DRAG)) return
            event.preventDefault()
            setOver(i)
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(event) => {
            const from = event.dataTransfer.getData(DRAG)
            if (!from) return
            event.preventDefault()
            setOver(null)
            onMove(Number(from), i)
          }}
        >
          <span className={styles.name} title={name}>
            {name}
          </span>
          {extra?.(i)}
          <IconButton label={`Move ${name} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => onMove(i, i - 1)} />
          <IconButton label={`Move ${name} down`} icon={<ArrowDown />} disabled={i === names.length - 1} onClick={() => onMove(i, i + 1)} />
          <IconButton label={`Remove ${name}`} icon={<X />} onClick={() => onRemove(i)} />
        </li>
      ))}
    </ol>
  )
}
