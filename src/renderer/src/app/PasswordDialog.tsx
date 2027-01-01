import { useState, type FormEvent } from 'react'
import { usePasswordPrompt } from '../doc/session'
import { Button, Dialog, TextInput } from '../ui'
import styles from './PasswordDialog.module.css'

export function PasswordDialog() {
  const request = usePasswordPrompt((s) => s.request)
  const [password, setPassword] = useState('')

  const answer = (value: string | null): void => {
    setPassword('')
    request?.answer(value)
  }
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (password) answer(password)
  }

  return (
    <Dialog
      open={request !== null}
      onClose={() => answer(null)}
      title="Password required"
      actions={
        <>
          <Button label="Cancel" onClick={() => answer(null)} />
          <Button variant="primary" label="Open" type="submit" form="password-form" disabled={!password} />
        </>
      }
    >
      <form id="password-form" className={styles.form} onSubmit={submit}>
        <p className={styles.text}>
          <strong>{request?.name}</strong> is protected. Enter its password to open it.
        </p>
        <TextInput
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          // Hidden again as soon as another try is being typed.
          error={request?.retry && !password ? 'Wrong password' : undefined}
        />
      </form>
    </Dialog>
  )
}
