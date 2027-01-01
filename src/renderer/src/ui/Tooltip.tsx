import { Tooltip as Radix } from 'radix-ui'
import { cloneElement, type ReactElement } from 'react'
import { OVERLAY_OFFSET } from './overlay'
import styles from './Tooltip.module.css'

export function Tooltip({
  label,
  shortcut,
  children
}: {
  label: string
  shortcut?: string
  children: ReactElement<{ title?: string }>
}) {
  return (
    <Radix.Provider delayDuration={400}>
      <Radix.Root>
        {/* An empty title stops the native tooltip showing on top of this one. */}
        <Radix.Trigger asChild>{cloneElement(children, { title: '' })}</Radix.Trigger>
        <Radix.Portal>
          <Radix.Content className={styles.tooltip} sideOffset={OVERLAY_OFFSET} collisionPadding={OVERLAY_OFFSET}>
            {label}
            {shortcut && <kbd className={styles.shortcut}>{shortcut}</kbd>}
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Radix.Provider>
  )
}
