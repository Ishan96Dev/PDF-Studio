// The form's fields, filled in where they are on the page.
import { useEffect, useState, type CSSProperties } from 'react'
import { useDraftSlot } from '../../doc/drafts'
import type { PageOverlayProps } from '../overlay'
import { change } from './actions'
import styles from './annotate.module.css'
import { useOnPage, widgetsOn, type Widget } from './list'
import type { FieldValue } from './model'

type Props = { widget: Widget; style: CSSProperties; sessionId: string; fill(value: FieldValue): Promise<boolean> }

function TextField({ widget, style, sessionId, fill }: Props) {
  const saved = String(widget.value)
  const [value, setValue] = useState(saved)
  useEffect(() => setValue(saved), [saved])
  const draft = useDraftSlot(sessionId, { retry: true })
  const common = {
    className: styles.field,
    style,
    value,
    'aria-label': widget.name,
    maxLength: widget.maxLength,
    onChange: (e: { target: { value: string } }) => {
      const typed = e.target.value
      setValue(typed)
      if (typed === saved) draft.drop()
      else draft.keep(() => fill(typed))
    },
    onBlur: () => void draft.finish()
  }
  return widget.multiline ? (
    <textarea {...common} />
  ) : (
    <input type="text" {...common} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  )
}

function Field(props: Props) {
  const { widget, style, fill } = props
  if (widget.kind === 'text') return <TextField {...props} />
  if (widget.kind === 'choice') {
    const value = widget.value as string[]
    return (
      <select
        className={styles.field}
        style={style}
        aria-label={widget.name}
        multiple={widget.multiple}
        value={widget.multiple ? value : (value[0] ?? '')}
        onChange={(e) => void fill([...e.target.selectedOptions].map((o) => o.value))}
      >
        {!widget.multiple && <option value="" />}
        {widget.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    )
  }
  const checked = widget.value === widget.on
  return (
    <input
      type={widget.kind}
      className={styles.field}
      style={style}
      aria-label={widget.kind === 'radio' ? `${widget.name}: ${widget.on}` : widget.name}
      checked={checked}
      onChange={() => void fill(widget.kind === 'radio' ? widget.on : !checked)}
    />
  )
}

export function FormLayer({ session, page, toViewRect, rotation, scale }: PageOverlayProps) {
  const widgets = useOnPage(widgetsOn, session.doc, page)
  return widgets
    .filter((widget) => !widget.readOnly)
    .map((widget) => {
      const box = toViewRect(widget.rect)
      // How the field's own writing is turned on screen.
      const angle = (((rotation - widget.rotation) % 360) + 360) % 360
      const [w, h] = angle % 180 ? [box.height, box.width] : [box.width, box.height]
      return (
        <Field
          key={widget.id}
          widget={widget}
          sessionId={session.id}
          style={{
            left: box.left + (box.width - w) / 2,
            top: box.top + (box.height - h) / 2,
            width: w,
            height: h,
            transform: angle ? `rotate(${angle}deg)` : undefined,
            fontSize: Math.min(12 * scale, h * 0.65)
          }}
          fill={(value) => change(session, 'Filling in', { type: 'annotate.fill', values: { [widget.name]: value } })}
        />
      )
    })
}
