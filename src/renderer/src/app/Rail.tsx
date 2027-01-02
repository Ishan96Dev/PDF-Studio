import { useSessions } from '../doc/session'
import { registry } from '../features/registry'
import { showTask } from '../features/show'
import { TASKS } from '../features/tasks'
import { showHome } from './commands'
import styles from './Rail.module.css'

// Read, and each task a feature has registered, in the fixed order.
export function Rail() {
  const task = useSessions((s) => s.task)
  const open = useSessions((s) => s.activeId !== null)
  const shown = TASKS.filter(({ id }) => {
    const def = registry.tasks.get(id)
    // With no document, only what works without one.
    return id === 'read' || (def && (open || def.standalone))
  })
  return (
    <nav className={styles.rail} aria-label="Tasks">
      {shown.map(({ id, title, icon: Icon }) => (
        <button
          key={id}
          type="button"
          className={styles.task}
          aria-current={task === id ? 'page' : undefined}
          onClick={() => (id === 'read' && !open ? showHome() : showTask(id))}
        >
          <Icon aria-hidden="true" />
          {title}
        </button>
      ))}
    </nav>
  )
}
