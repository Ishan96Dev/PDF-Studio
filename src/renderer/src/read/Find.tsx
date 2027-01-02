import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useSessions, type Session } from '../doc/session'
import { leaveFind, usePanelChoice } from '../panels/choice'
import { Checkbox, IconButton, SearchBox } from '../ui'
import { clearFind, NOTHING, search, stepMatch, useFind, type FindState } from './findState'
import type { SearchOptions } from './search'
import styles from './Read.module.css'
import { NO_TEXT } from './text'

// A pause in typing, so that a search is not begun for every letter.
const PAUSE = 200

const CHOICES: [keyof SearchOptions, string][] = [
  ['matchCase', 'Match case'],
  ['wholeWord', 'Whole word'],
  ['pattern', 'Use pattern']
]

function summary({ status, matches, current, truncated, read }: FindState, pages: number): string {
  if (status === 'searching') return read ? `Reading page ${read} of ${pages}…` : 'Searching…'
  if (status !== 'done') return ''
  if (!matches.length) return 'No matches'
  return `${current + 1} of ${matches.length}${truncated ? '+' : ''}`
}

export function Find({ session }: { session: Session }) {
  const { id, doc, reader } = session
  const state = useFind((s) => s.by[id]) ?? NOTHING
  const [query, setQuery] = useState(state.query)
  const [options, setOptions] = useState(state.options)
  const input = useRef<HTMLInputElement>(null)
  const focus = usePanelChoice((s) => s.focusFind)
  // What is typed or chosen has not been searched for yet.
  const pending = query !== state.query || CHOICES.some(([key]) => options[key] !== state.options[key])

  const run = (): void => {
    const now = useSessions.getState().sessions.find((s) => s.id === id)
    if (now) void search(now, query, options)
  }

  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(run, query ? PAUSE : 0)
    return () => clearTimeout(timer)
    // Only a change of what is wanted starts the wait again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, options])

  useEffect(() => {
    if (!focus) return
    input.current!.focus()
    input.current!.select()
    usePanelChoice.setState({ focusFind: false })
  }, [focus])

  const onKeyDown = (event: KeyboardEvent): void => {
    // The box sees a key first; it then reaches the panel around it.
    if (event.defaultPrevented) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
      clearFind(id)
      leaveFind()
      document.querySelector<HTMLElement>('[role="region"][aria-label="Pages"]')?.focus({ preventScroll: true })
    } else if (event.key === 'Enter' && event.target === input.current && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (pending) run()
      else stepMatch(id, event.shiftKey ? -1 : 1)
    }
  }

  const none = state.status !== 'done' || !state.matches.length

  return (
    <div className={styles.find} role="search" onKeyDown={onKeyDown}>
      <SearchBox
        label="Find in document"
        value={query}
        onChange={setQuery}
        error={state.error}
        inputRef={input}
        onKeyDown={onKeyDown}
      />
      {state.status === 'no-text' ? (
        <p className={styles.note} role="status">
          {NO_TEXT}
        </p>
      ) : (
        <div className={styles.results}>
          <span className={styles.count} role="status" data-testid="find-count">
            {summary(state, doc.numPages)}
          </span>
          <IconButton label="Previous match" icon={<ChevronUp />} disabled={none} onClick={() => stepMatch(id, -1)} />
          <IconButton label="Next match" icon={<ChevronDown />} disabled={none} onClick={() => stepMatch(id, 1)} />
        </div>
      )}
      <div className={styles.choices}>
        {CHOICES.map(([key, label]) => (
          <Checkbox
            key={key}
            label={label}
            checked={options[key]}
            onChange={(checked) => setOptions({ ...options, [key]: checked })}
          />
        ))}
      </div>
      {reader && <p className={styles.note}>Matches are highlighted in page view.</p>}
    </div>
  )
}
