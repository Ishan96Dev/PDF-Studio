import { ContextMenu as Radix } from 'radix-ui'
import type { ReactElement } from 'react'
import styles from './Menu.module.css'
import { MenuRows, type MenuItem } from './MenuRows'
import { OVERLAY_OFFSET, useAfterClose } from './overlay'

export function ContextMenu({ trigger, items }: { trigger: ReactElement; items: MenuItem[] }) {
  const { choose, onCloseAutoFocus } = useAfterClose()
  return (
    <Radix.Root>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content className={styles.panel} collisionPadding={OVERLAY_OFFSET} onCloseAutoFocus={onCloseAutoFocus}>
          <MenuRows menu={Radix} items={items} choose={choose} />
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}
