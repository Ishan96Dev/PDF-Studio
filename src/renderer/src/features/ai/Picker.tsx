// A list to choose from, with a logo and tags on each row and room for a search
// and filters above. The list is the only part of it that scrolls.
import { Check, ChevronDown, Search } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import overlay from '../../ui/Overlay.module.css'
import styles from './picker.module.css'

export type Row = { value: string; label: string; icon: ReactNode; tags?: ReactNode }

// Up and down move along the rows; from the search box, down goes into them.
function move(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'ArrowDown' ? Math.min(rows.length - 1, at + 1) : Math.max(0, at - 1)
  event.preventDefault()
  rows[next]?.focus()
}

export function Picker({
  label,
  value,
  shown,
  rows,
  onChange,
  disabled,
  searchable,
  controls,
  empty = 'Nothing matches.'
}: {
  label: string
  value: string
  // The chosen row, drawn on the button even when filtered out of the list.
  shown: Row
  rows: Row[]
  onChange: (value: string) => void
  disabled?: boolean
  searchable?: boolean
  controls?: ReactNode
  empty?: ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const listed = wanted ? rows.filter((row) => row.label.toLowerCase().includes(wanted)) : rows
  return (
    <div className={styles.field}>
      <span className={styles.label} id={id}>
        {label}
      </span>
      {/* Modal, so that the list also scrolls when it opens over a dialog. */}
      <Popover.Root
        modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setQuery('')
        }}
      >
        <Popover.Trigger className={styles.trigger} aria-label={label} disabled={disabled}>
          {shown.icon}
          <span className={styles.name}>{shown.label}</span>
          <ChevronDown className={styles.chevron} aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className={`${overlay.pop} ${styles.panel}`}
            align="start"
            sideOffset={4}
            collisionPadding={8}
            aria-labelledby={id}
            onKeyDown={move}
          >
            {searchable && (
              <div className={styles.search}>
                <Search aria-hidden="true" />
                <input
                  type="search"
                  aria-label={`Search ${label.toLowerCase()}s`}
                  placeholder="Search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            {controls}
            <div className={styles.list} role="listbox" aria-label={label}>
              {listed.map((row) => (
                <button
                  key={row.value}
                  type="button"
                  role="option"
                  aria-selected={row.value === value}
                  className={styles.row}
                  onClick={() => {
                    setOpen(false)
                    onChange(row.value)
                  }}
                >
                  {row.icon}
                  <span className={styles.what}>
                    <span className={styles.name}>{row.label}</span>
                    {row.tags}
                  </span>
                  <Check className={styles.check} aria-hidden="true" />
                </button>
              ))}
              {!listed.length && <p className={styles.empty}>{empty}</p>}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
