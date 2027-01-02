import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { Toast as Radix } from 'radix-ui'
import { useState, type CSSProperties } from 'react'
import { create } from 'zustand'
import styles from './Toast.module.css'

type Kind = 'info' | 'success' | 'error'
type Item = { id: number; message: string; kind: Kind; title: string }

const useToasts = create<{ items: Item[] }>(() => ({ items: [] }))
let lastId = 0

// More than this at once is a wall; the oldest make way.
const MOST = 4

const TITLES: Record<Kind, string> = { info: 'Notice', success: 'Done', error: 'Something went wrong' }

// Callable from anywhere; <Toaster /> shows what is queued.
export function toast(message: string, kind: Kind = 'info', title = TITLES[kind]): void {
  useToasts.setState(({ items }) => ({ items: [...items, { id: ++lastId, message, kind, title }].slice(-MOST) }))
}

const icons = { info: Info, success: CircleCheck, error: CircleAlert }

function Message({ id, message, kind, title }: Item) {
  const [open, setOpen] = useState(true)
  // Pointed at, focused or in a window left behind, the time stands still.
  const [paused, setPaused] = useState(false)
  const Icon = icons[kind]
  // Errors take longer to read and matter more.
  const duration = kind === 'error' ? 10000 : 5000
  return (
    <Radix.Root
      className={`${styles.toast} ${styles[kind]}`}
      open={open}
      duration={duration}
      type={kind === 'error' ? 'foreground' : 'background'}
      onPause={() => setPaused(true)}
      onResume={() => setPaused(false)}
      data-kind={kind}
      onOpenChange={(next) => {
        setOpen(next)
        // Dropped after the exit animation has had time to play.
        if (!next) setTimeout(() => useToasts.setState(({ items }) => ({ items: items.filter((i) => i.id !== id) })), 300)
      }}
    >
      <span className={styles.badge} aria-hidden="true">
        <Icon />
      </span>
      <div className={styles.text}>
        <Radix.Title className={styles.title}>{title}</Radix.Title>
        <Radix.Description className={styles.message} data-toast-message="">
          {message}
        </Radix.Description>
      </div>
      <Radix.Close className={styles.close} aria-label="Dismiss">
        <X aria-hidden="true" />
      </Radix.Close>
      <span
        className={styles.progress}
        aria-hidden="true"
        data-paused={paused || undefined}
        style={{ '--toast-time': `${duration}ms` } as CSSProperties}
      />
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
