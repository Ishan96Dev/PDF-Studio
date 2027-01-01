import { Minus, Plus } from 'lucide-react'
import { useId } from 'react'
import { Field } from './Field'
import styles from './Field.module.css'
import own from './NumberInput.module.css'
import { useDraft } from './useDraft'

export function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step?: number
  disabled?: boolean
}) {
  const id = useId()
  const set = (next: number): void => {
    // Rounding hides binary fraction noise such as 0.1 + 0.2.
    const clamped = Math.min(max, Math.max(min, Number(next.toFixed(10))))
    if (clamped !== value) onChange(clamped)
  }
  const parse = (text: string | null): number | undefined =>
    text?.trim() && Number.isFinite(Number(text)) ? Number(text) : undefined
  const draft = useDraft(String(value), (text) => {
    const typed = parse(text)
    if (typed !== undefined) set(typed)
  })
  // Steps from what is on screen, so typed but uncommitted text is not lost.
  const stepBy = (direction: 1 | -1): void => {
    const from = parse(draft.text) ?? value
    draft.reset()
    set(from + direction * step)
  }

  const stepper = (direction: 1 | -1, verb: string, atLimit: boolean, Icon: typeof Plus) => (
    <button
      type="button"
      className={styles.adornment}
      // Arrow keys do this from the field, so the buttons stay out of the tab order.
      tabIndex={-1}
      aria-label={`${verb} ${label.toLowerCase()}`}
      onClick={() => stepBy(direction)}
      disabled={disabled || atLimit}
    >
      <Icon aria-hidden="true" />
    </button>
  )

  return (
    <Field label={label} htmlFor={id} disabled={disabled}>
      <div className={`${styles.box} ${own.box}`}>
        {stepper(-1, 'Decrease', value <= min, Minus)}
        <input
          id={id}
          type="text"
          inputMode="decimal"
          role="spinbutton"
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          className={`${styles.input} ${own.input}`}
          disabled={disabled}
          {...draft.inputProps}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              stepBy(e.key === 'ArrowUp' ? 1 : -1)
            } else draft.inputProps.onKeyDown(e)
          }}
        />
        {stepper(1, 'Increase', value >= max, Plus)}
      </div>
    </Field>
  )
}
