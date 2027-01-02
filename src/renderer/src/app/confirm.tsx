// One question at a time, with the buttons it needs.
import { create } from 'zustand'
import { Button, Dialog } from '../ui'
import styles from './confirm.module.css'

export type Question = {
  title: string
  message: string
  actions: { id: string; label: string; primary?: boolean }[]
}

const useConfirm = create<{ question: (Question & { answer(id: string | null): void }) | null }>(() => ({
  question: null
}))

let turn = Promise.resolve<unknown>(null)

// Resolves with the id of the button pressed, or null if the dialog was closed.
export function confirm(question: Question): Promise<string | null> {
  const next = turn.then(
    () =>
      new Promise<string | null>((resolve) => {
        const answer = (id: string | null): void => {
          useConfirm.setState({ question: null })
          resolve(id)
        }
        useConfirm.setState({ question: { ...question, answer } })
      })
  )
  turn = next
  return next
}

// Whether a question is on screen, so that nothing else covers it.
export const useAsking = (): boolean => useConfirm((s) => s.question !== null)

export function ConfirmDialog() {
  const question = useConfirm((s) => s.question)
  return (
    <Dialog
      open={question !== null}
      onClose={() => question?.answer(null)}
      title={question?.title ?? ''}
      actions={question?.actions.map(({ id, label, primary }) => (
        <Button key={id} label={label} variant={primary ? 'primary' : 'secondary'} onClick={() => question.answer(id)} />
      ))}
    >
      <p className={styles.message}>{question?.message}</p>
    </Dialog>
  )
}
