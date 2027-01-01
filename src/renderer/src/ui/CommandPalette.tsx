import { Command as Cmdk } from 'cmdk'
import { Search } from 'lucide-react'
import { Dialog } from 'radix-ui'
import styles from './CommandPalette.module.css'
import overlay from './Overlay.module.css'
import { useAfterClose, useReturnFocus } from './overlay'

export type Command = { id: string; title: string; keywords?: string[]; run(): void }

// Every typed word must appear in the title or a keyword. Plain substrings, so
// no loose letter-by-letter matches turn up.
function match(_id: string, search: string, keywords: string[] = []): number {
  const text = keywords.join(' ').toLowerCase()
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
    ? 1
    : 0
}

export function CommandPalette({
  open,
  onClose,
  commands
}: {
  open: boolean
  onClose: () => void
  commands: Command[]
}) {
  const { choose, onCloseAutoFocus: run } = useAfterClose()
  const returnFocus = useReturnFocus(open, run)
  return (
    <Dialog.Root open={open} onOpenChange={(next) => next || onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlay.scrim} />
        <Dialog.Content className={styles.palette} aria-describedby={undefined} {...returnFocus}>
          <Dialog.Title className={styles.hidden}>Command palette</Dialog.Title>
          <Cmdk label="Command palette" filter={match} loop>
            <div className={styles.search}>
              <Search aria-hidden="true" />
              <Cmdk.Input className={styles.input} placeholder="Type a command" />
            </div>
            <Cmdk.List className={styles.list} label="Commands">
              <Cmdk.Empty className={styles.empty}>No matching commands</Cmdk.Empty>
              {commands.map((command) => (
                <Cmdk.Item
                  key={command.id}
                  className={styles.item}
                  value={command.id}
                  keywords={[command.title, ...(command.keywords ?? [])]}
                  onSelect={() => {
                    choose(() => command.run())
                    onClose()
                  }}
                >
                  {command.title}
                </Cmdk.Item>
              ))}
            </Cmdk.List>
          </Cmdk>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
