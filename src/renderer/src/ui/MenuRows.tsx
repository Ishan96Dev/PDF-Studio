import type { DropdownMenu } from 'radix-ui'
import type { ReactNode } from 'react'
import styles from './Menu.module.css'

export type MenuItem =
  | { id: string; label: string; icon?: ReactNode; shortcut?: string; disabled?: boolean; run(): void }
  | 'separator'

// Both Radix menus have Item and Separator with the same props.
export function MenuRows({
  menu: Menu,
  items,
  choose
}: {
  menu: Pick<typeof DropdownMenu, 'Item' | 'Separator'>
  items: MenuItem[]
  choose: (run: () => void) => void
}) {
  // Labels stay in one column when only some items have icons.
  const icons = items.some((item) => item !== 'separator' && item.icon)
  return items.map((item, index) =>
    item === 'separator' ? (
      <Menu.Separator key={index} className={styles.separator} />
    ) : (
      <Menu.Item
        key={item.id}
        className={styles.item}
        disabled={item.disabled}
        onSelect={() => choose(() => item.run())}
      >
        {icons && (
          <span className={styles.icon} aria-hidden="true">
            {item.icon}
          </span>
        )}
        {item.label}
        {item.shortcut && <span className={styles.shortcut}>{item.shortcut}</span>}
      </Menu.Item>
    )
  )
}
