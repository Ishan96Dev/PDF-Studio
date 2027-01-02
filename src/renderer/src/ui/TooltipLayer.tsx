// One tooltip for the whole window, in place of the system's: every `title`
// attribute shows in it. A "(Ctrl+Z)" at the end of a title is shown as keys.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Keys } from './Tooltip'
import styles from './Tooltip.module.css'

const DELAY = 400
const GAP = 8

const SHORTCUT = /\s*\(((?:(?:Ctrl|Shift|Alt)\+)*(?:F\d{1,2}|[A-Z0-9+=\-]))\)$/

export function splitShortcut(title: string): { label: string; shortcut?: string } {
  const found = SHORTCUT.exec(title)
  return found ? { label: title.slice(0, found.index), shortcut: found[1] } : { label: title }
}

export function TooltipLayer() {
  const [tip, setTip] = useState<{ target: Element; title: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // The element whose title is held, so that the system shows nothing.
    let held: { element: Element; title: string } | null = null
    const drop = (): void => {
      clearTimeout(timer)
      if (held && !held.element.getAttribute('title')) held.element.setAttribute('title', held.title)
      held = null
      setTip(null)
    }
    const take = (from: EventTarget | null, wait: number): void => {
      if (!(from instanceof Element)) return
      if (held?.element.contains(from)) return
      const element = from.closest('[title]')
      if (held) drop()
      const title = element?.getAttribute('title')
      if (!element || !title) return
      held = { element, title }
      element.setAttribute('title', '')
      timer = setTimeout(() => element.isConnected && setTip({ target: element, title }), wait)
    }
    const over = (event: PointerEvent): void => take(event.target, DELAY)
    const focus = (event: FocusEvent): void => {
      // Only a focus that came from the keyboard asks for a tooltip.
      if (event.target instanceof Element && event.target.matches(':focus-visible')) take(event.target, 0)
    }
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') drop()
    }
    const out = (event: PointerEvent): void => {
      if (held && !held.element.contains(event.relatedTarget as Node | null)) drop()
    }
    const listeners = [
      ['pointerover', over],
      ['pointerout', out],
      ['pointerdown', drop],
      ['focusin', focus],
      ['focusout', drop],
      ['keydown', key],
      ['scroll', drop],
      ['blur', drop]
    ] as [string, EventListener][]
    for (const [type, listener] of listeners) window.addEventListener(type, listener, true)
    return () => {
      drop()
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true)
    }
  }, [])

  // Under what it describes, or over it where there is no room, and never off the
  // window. The arrow keeps pointing at it.
  useLayoutEffect(() => {
    const element = box.current
    if (!tip || !element) return
    const at = tip.target.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = element
    const middle = at.left + at.width / 2
    const left = Math.max(GAP, Math.min(window.innerWidth - width - GAP, middle - width / 2))
    const above = at.bottom + GAP + height > window.innerHeight
    element.style.left = `${left}px`
    element.style.top = `${above ? at.top - GAP - height : at.bottom + GAP}px`
    element.dataset.side = above ? 'top' : 'bottom'
    arrow.current!.style.left = `${Math.max(GAP, Math.min(width - GAP, middle - left))}px`
  }, [tip])

  if (!tip) return null
  const { label, shortcut } = splitShortcut(tip.title)
  return createPortal(
    <div ref={box} role="tooltip" className={`${styles.tooltip} ${styles.floating}`}>
      <span className={styles.label}>{label}</span>
      {shortcut && <Keys shortcut={shortcut} />}
      <span ref={arrow} className={styles.arrow} aria-hidden="true" />
    </div>,
    // Inside an open dialog, so that it is not behind it.
    tip.target.closest('[role="dialog"]') ?? document.body
  )
}
