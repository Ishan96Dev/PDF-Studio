import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { Select as Radix } from 'radix-ui'
import type { ComponentPropsWithRef } from 'react'
import menu from './Menu.module.css'
import { OVERLAY_OFFSET } from './overlay'
import styles from './Select.module.css'

export type Option = { value: string; label: string; disabled?: boolean }

// The trigger and list alone; Select adds the label, the calendar uses it bare.
export function SelectControl({
  value,
  onChange,
  options,
  className,
  ...trigger
}: Omit<ComponentPropsWithRef<'button'>, 'value' | 'onChange'> & {
  value: string
  onChange: (v: string) => void
  options: Option[]
}) {
  return (
    <Radix.Root value={value} onValueChange={onChange} disabled={trigger.disabled}>
      <Radix.Trigger {...trigger} className={`${styles.trigger} ${className ?? ''}`}>
        <span className={styles.value}>
          <Radix.Value />
        </span>
        <Radix.Icon className={styles.chevron}>
          <ChevronDown aria-hidden="true" />
        </Radix.Icon>
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          className={`${menu.panel} ${styles.list}`}
          position="popper"
          sideOffset={OVERLAY_OFFSET}
          collisionPadding={OVERLAY_OFFSET}
        >
          <Radix.ScrollUpButton className={styles.scroll}>
            <ChevronUp aria-hidden="true" />
          </Radix.ScrollUpButton>
          <Radix.Viewport>
            {options.map((option) => (
              <Radix.Item key={option.value} className={menu.item} value={option.value} disabled={option.disabled}>
                <span className={menu.icon}>
                  <Radix.ItemIndicator>
                    <Check aria-hidden="true" />
                  </Radix.ItemIndicator>
                </span>
                <Radix.ItemText>{option.label}</Radix.ItemText>
              </Radix.Item>
            ))}
          </Radix.Viewport>
          <Radix.ScrollDownButton className={styles.scroll}>
            <ChevronDown aria-hidden="true" />
          </Radix.ScrollDownButton>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}
