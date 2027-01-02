import { Tooltip as Radix } from 'radix-ui'
import { cloneElement, type ReactElement } from 'react'
import { OVERLAY_OFFSET } from './overlay'
import styles from './Tooltip.module.css'

// Each key of a shortcut as a cap of its own; "Ctrl++" ends in the + key.
export function Keys({ shortcut }: { shortcut: string }) {
  return (
    <span className={styles.keys}>
      {shortcut.split(/\+(?!$)/).map((key, i) => (
        <kbd key={i} className={styles.key}>
          {key}
        </kbd>
      ))}
    </span>
  )
}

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
            <span className={styles.label}>{label}</span>
            {shortcut && <Keys shortcut={shortcut} />}
            <Radix.Arrow className={styles.point} />
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Radix.Provider>
  )
}
