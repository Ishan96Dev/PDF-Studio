import { Check } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { useId, useState } from 'react'
import { contrast } from '../theme/theme'
import styles from './ColorPicker.module.css'
import field from './Field.module.css'
import { errorProps } from './Field'
import { useDraft } from './useDraft'

export function ColorPicker({
  label,
  value,
  onChange,
  swatches,
  disabled
}: {
  label: string
  value: string
  onChange: (hex: string) => void
  swatches: string[]
  disabled?: boolean
}) {
  const id = useId()
  const [invalid, setInvalid] = useState(false)
  const draft = useDraft(value, (text) => {
    const digits = /^#?([0-9a-f]{6})$/i.exec(text.trim())?.[1]
    setInvalid(!digits)
    if (!digits) return false
    const hex = `#${digits.toUpperCase()}`
    if (hex !== value.toUpperCase()) onChange(hex)
    return true
  })
  // Dropping the typed text (Escape or a swatch) drops its error with it.
  const error = invalid && draft.dirty ? 'Enter a colour such as #1A2B3C' : undefined
  const selected = swatches.find((swatch) => swatch.toLowerCase() === value.toLowerCase()) ?? ''

  return (
    <div className={styles.picker} data-disabled={disabled || undefined}>
      <span className={styles.legend} id={id}>
        {label}
      </span>
      <RadioGroup.Root
        className={styles.swatches}
        aria-labelledby={id}
        value={selected}
        onValueChange={(swatch) => {
          draft.reset()
          onChange(swatch)
        }}
        disabled={disabled}
      >
        {swatches.map((swatch) => (
          <RadioGroup.Item
            key={swatch}
            className={styles.swatch}
            value={swatch}
            aria-label={swatch}
            title={swatch}
            // The swatch colour is data, not theme.
            style={{ background: swatch, color: `var(--on-swatch-${contrast(swatch, '#FFFFFF') >= 3 ? 'dark' : 'light'})` }}
          >
            <RadioGroup.Indicator className={styles.check}>
              <Check aria-hidden="true" strokeWidth={3} />
            </RadioGroup.Indicator>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <div className={`${field.box} ${styles.hexBox}`}>
        <input
          type="text"
          className={`${field.input} ${styles.hex}`}
          aria-label={`${label} hex value`}
          spellCheck={false}
          disabled={disabled}
          {...draft.inputProps}
          {...errorProps(id, error)}
        />
      </div>
      {error && (
        <span className={field.error} id={`${id}-error`} role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
