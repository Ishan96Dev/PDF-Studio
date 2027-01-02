import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useId, useRef, useState, type ChangeEvent } from 'react'
import { DayPicker, type ChevronProps, type DropdownProps } from 'react-day-picker'
import { Button } from './Button'
import styles from './DatePicker.module.css'
import { Field } from './Field'
import field from './Field.module.css'
import { OVERLAY_OFFSET } from './overlay'
import { SelectControl } from './SelectControl'

const format = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// The app's own list in place of the native select.
function CalendarDropdown({ options = [], value, onChange, 'aria-label': label }: DropdownProps) {
  return (
    <SelectControl
      className={styles.dropdown}
      aria-label={label}
      value={String(value)}
      options={options.map((o) => ({ value: String(o.value), label: o.label, disabled: o.disabled }))}
      // DayPicker reads only target.value from the event.
      onChange={(next) => onChange?.({ target: { value: next } } as ChangeEvent<HTMLSelectElement>)}
    />
  )
}

function Chevron({ orientation }: ChevronProps) {
  const Icon = orientation === 'left' ? ChevronLeft : ChevronRight
  return <Icon className={styles.chevron} aria-hidden="true" />
}

const classNames = {
  root: styles.calendar,
  month: styles.month,
  month_caption: styles.caption,
  dropdowns: styles.dropdowns,
  button_previous: styles.nav,
  button_next: styles.nav,
  month_grid: styles.grid,
  weekday: styles.weekday,
  day: styles.day,
  day_button: styles.dayButton,
  selected: styles.selected,
  today: styles.today,
  outside: styles.outside
}

export function DatePicker({
  label,
  value,
  onChange,
  disabled
}: {
  label: string
  value: Date | null
  onChange: (d: Date | null) => void
  disabled?: boolean
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const pick = (date: Date | null): void => {
    setOpen(false)
    onChange(date)
  }
  const thisYear = new Date().getFullYear()

  return (
    <Field label={label} htmlFor={id} disabled={disabled}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <div className={`${field.box} ${styles.box}`} data-disabled={disabled || undefined}>
          <Popover.Trigger
            ref={trigger}
            id={id}
            className={styles.trigger}
            aria-label={`${label}: ${value ? format.format(value) : 'Select date'}`}
            disabled={disabled}
          >
            <CalendarDays aria-hidden="true" />
            <span className={value ? undefined : styles.placeholder}>
              {value ? format.format(value) : 'Select date'}
            </span>
          </Popover.Trigger>
          {value && !disabled && (
            <button
              type="button"
              className={field.adornment}
              aria-label={`Clear ${label.toLowerCase()}`}
              onClick={() => {
                onChange(null)
                trigger.current?.focus()
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <Popover.Portal>
          <Popover.Content
            className={styles.popover}
            align="start"
            sideOffset={OVERLAY_OFFSET}
            collisionPadding={OVERLAY_OFFSET}
            aria-label={label}
          >
            <DayPicker
              mode="single"
              required
              autoFocus
              selected={value ?? undefined}
              defaultMonth={value ?? undefined}
              onSelect={pick}
              captionLayout="dropdown"
              navLayout="around"
              startMonth={new Date(1900, 0)}
              endMonth={new Date(thisYear + 50, 11)}
              showOutsideDays
              // Six rows always, so the popover does not jump between months.
              fixedWeeks
              classNames={classNames}
              components={{ Dropdown: CalendarDropdown, Chevron }}
            />
            <div className={styles.footer}>
              <Button
                label="Today"
                variant="ghost"
                onClick={() => {
                  const now = new Date()
                  pick(new Date(now.getFullYear(), now.getMonth(), now.getDate()))
                }}
              />
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </Field>
  )
}
