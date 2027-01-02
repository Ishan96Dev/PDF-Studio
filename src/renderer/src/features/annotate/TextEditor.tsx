// Typing on the page. Enter writes it, Shift+Enter starts a line, Esc gives up.
import { useRef, useState, type KeyboardEvent } from 'react'
import { useDraftSlot } from '../../doc/drafts'
import { Button } from '../../ui'
import styles from './annotate.module.css'
import type { Point } from './geometry'

export function TextEditor({
  sessionId,
  at,
  note,
  size,
  color,
  page,
  onDone
}: {
  sessionId: string
  at: Point
  // The page's size on screen, which the editor is kept within.
  page: { width: number; height: number }
  // A note's card, rather than text written straight on the page.
  note?: boolean
  // CSS pixels.
  size?: number
  color?: string
  onDone(text: string | null): unknown
}) {
  const [text, setText] = useState('')
  const done = useRef(false)
  const draft = useDraftSlot(sessionId)
  const close = (value: string | null): unknown => {
    if (done.current) return
    done.current = true
    return onDone(value?.trim() ? value.replace(/\s+$/, '') : null)
  }
  const finish = (value: string | null): void => {
    if (value?.trim()) {
      draft.keep(() => close(value))
      void draft.finish()
    } else {
      draft.drop()
      close(value)
    }
  }
  const type = (value: string): void => {
    setText(value)
    if (value.trim()) draft.keep(() => close(value))
    else draft.drop()
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    // The page's own keys must not act on what is being typed. Saving and
    // printing still work.
    if (!event.ctrlKey) event.stopPropagation()
    if (event.key === 'Escape') finish(null)
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      finish(text)
    }
  }
  return (
    <div
      className={`${styles.editor} ${note ? styles.note : ''}`}
      style={{
        left: Math.max(0, Math.min(at[0], page.width - (note ? 250 : 230))),
        top: Math.max(0, Math.min(at[1], page.height - (note ? 170 : 40)))
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <textarea
        autoFocus
        aria-label={note ? 'Note' : 'Text to add'}
        rows={note ? 4 : 1}
        style={note ? undefined : { fontSize: size, color }}
        value={text}
        onChange={(e) => type(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={note ? undefined : () => finish(text)}
      />
      {note && (
        <div className={styles.row}>
          <Button variant="primary" label="Add note" onClick={() => finish(text)} />
          <Button label="Cancel" onClick={() => finish(null)} />
        </div>
      )}
    </div>
  )
}
