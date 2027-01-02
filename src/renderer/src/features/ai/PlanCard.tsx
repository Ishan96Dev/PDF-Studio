// The changes a model proposes: nothing happens until Apply is pressed.
import { Wand2 } from 'lucide-react'
import type { Session } from '../../doc/session'
import { Button } from '../../ui'
import { describe } from './agent'
import styles from './ai.module.css'
import { applyPlan, dropPlan } from './run'
import { report, useChat, type Proposal } from './store'

export function PlanCard({ session, at, plan }: { session: Session; at: number; plan: Proposal }) {
  const busy = useChat(session.id).busy
  const stale = plan.state === 'offered' && session.revision !== plan.revision
  return (
    <section className={styles.plan} aria-label="Proposed changes">
      <strong>{plan.state === 'done' ? 'Changes made' : 'Proposed changes'}</strong>
      <ol className={styles.planList}>
        {plan.done
          ? plan.done.map((d, i) => <li key={i}>{d.ok ? `${d.text}: done` : `${d.text}: not done. ${d.why}`}</li>)
          : plan.actions.map((action, i) => <li key={i}>{describe(action)}</li>)}
      </ol>
      {plan.skipped.map((why, i) => (
        <p key={i} className={styles.warning}>
          {why}
        </p>
      ))}
      {plan.state === 'offered' && plan.actions.length > 0 && (
        <div className={styles.row}>
          <Button label="Apply changes" variant="primary" icon={<Wand2 />} disabled={!!busy || stale} onClick={() => void applyPlan(session.id, at).catch(report)} />
          <Button label="Discard" variant="ghost" disabled={!!busy} onClick={() => dropPlan(session.id, at)} />
        </div>
      )}
      {stale && <p className={styles.muted}>The document has changed since this was proposed. Ask again.</p>}
      {plan.state === 'dropped' && <p className={styles.muted}>Not applied.</p>}
      {plan.state === 'done' && <p className={styles.muted}>Check the pages. Ctrl+Z undoes one step at a time; nothing is saved yet.</p>}
    </section>
  )
}
