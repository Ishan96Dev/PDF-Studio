// A surface over a page on which a box can be dragged out.
import { useState, type PointerEvent, type ReactNode } from 'react'
import type { ViewRect } from '../overlay'
import styles from './protect.module.css'

export function DragSurface({
  onBox,
  onClick,
  label,
  children
}: {
  onBox?: (rect: ViewRect) => void
  onClick?: (left: number, top: number) => void
  label: string
  children?: ReactNode
}) {
  const [box, setBox] = useState<{ x: number; y: number; rect: ViewRect } | null>(null)
  const at = (event: PointerEvent): [number, number] => {
    const own = event.currentTarget.getBoundingClientRect()
    return [
      Math.min(own.width, Math.max(0, event.clientX - own.left)),
      Math.min(own.height, Math.max(0, event.clientY - own.top))
    ]
  }
  return (
    <div
      className={styles.surface}
      data-surface={label}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.target !== event.currentTarget) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const [x, y] = at(event)
        setBox({ x, y, rect: { left: x, top: y, width: 0, height: 0 } })
      }}
      onPointerMove={(event) => {
        if (!box) return
        const [x, y] = at(event)
        setBox({
          ...box,
          rect: { left: Math.min(x, box.x), top: Math.min(y, box.y), width: Math.abs(x - box.x), height: Math.abs(y - box.y) }
        })
      }}
      onPointerUp={() => {
        if (!box) return
        setBox(null)
        if (box.rect.width > 4 && box.rect.height > 4) onBox?.(box.rect)
        else onClick?.(box.x, box.y)
      }}
      onPointerCancel={() => setBox(null)}
    >
      {children}
      {box && onBox && <div className={styles.box} style={box.rect} />}
    </div>
  )
}
