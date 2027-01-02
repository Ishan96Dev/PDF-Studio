// A model's reply, drawn as safe text: no HTML, no pictures, and no link that
// opens anything. A page reference jumps to its page.
import Markdown, { type Components } from 'react-markdown'
import type { Session } from '../../doc/session'
import { scrollToPage } from '../../view/state'
import styles from './ai.module.css'
import { linkPages } from './prompt'
import type { Turn } from './store'

export function Answer({ turn, session }: { turn: Turn; session: Session }) {
  const components: Components = {
    a: ({ href, children }) => {
      const page = /^#page-(\d+)$/.exec(href ?? '')?.[1]
      if (page && Number(page) <= session.doc.numPages) {
        return (
          <button type="button" className={styles.ref} onClick={() => scrollToPage(session.id, Number(page))}>
            {children}
          </button>
        )
      }
      return (
        <span>
          {children}
          {href && ` (${href})`}
        </span>
      )
    },
    img: ({ alt }) => <span>{alt}</span>
  }
  return (
    <div className={styles.answer} data-selectable>
      {turn.thinking && (
        <details className={styles.thinking}>
          <summary>{turn.text || turn.error ? 'Thinking' : 'Thinking…'}</summary>
          <p>{turn.thinking}</p>
        </details>
      )}
      <Markdown components={components}>{linkPages(turn.text, session.doc.numPages)}</Markdown>
      {turn.error && (
        <p className={styles.error} role="alert">
          {turn.error}
        </p>
      )}
    </div>
  )
}
