import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { Toast as Radix } from 'radix-ui'
import { useState } from 'react'
import { create } from 'zustand'
import styles from './Toast.module.css'

type Kind = 'info' | 'success' | 'error'
type Item = { id: number; message: string; kind: Kind }

const useToasts = create<{ items: Item[] }>(() => ({ items: [] }))
let lastId = 0

// Callable from anywhere; <Toaster /> shows what is queued.
export function toast(message: string, kind: Kind = 'info'): void {
  useToasts.setState(({ items }) => ({ items: [...items, { id: ++lastId, message, kind }] }))
}

const icons = { info: Info, success: CircleCheck, error: CircleAlert }

function Message({ id, message, kind }: Item) {
  const [open, setOpen] = useState(true)
  const Icon = icons[kind]
  return (
    <Radix.Root
      className={`${styles.toast} ${styles[kind]}`}
      open={open}
      // Errors take longer to read and matter more.
      duration={kind === 'error' ? 10000 : 5000}
      type={kind === 'error' ? 'foreground' : 'background'}
      onOpenChange={(next) => {
        setOpen(next)
        // Dropped after the exit animation has had time to play.
        if (!next) setTimeout(() => useToasts.setState(({ items }) => ({ items: items.filter((i) => i.id !== id) })), 300)
      }}
    >
      <Icon className={styles.icon} aria-hidden="true" />
      <Radix.Description className={styles.message} data-toast-message="">
        {message}
      </Radix.Description>
      <Radix.Close className={styles.close} aria-label="Dismiss">
        <X aria-hidden="true" />
      </Radix.Close>
    </Radix.Root>
  )
}

export function Toaster() {
  const items = useToasts((state) => state.items)
  return (
    <Radix.Provider swipeDirection="right">
      {items.map((item) => (
        <Message key={item.id} {...item} />
      ))}
      <Radix.Viewport className={styles.viewport} />
    </Radix.Provider>
  )
}
