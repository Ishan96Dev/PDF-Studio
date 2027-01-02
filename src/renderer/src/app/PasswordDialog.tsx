import { useEffect, useRef, useState, type FormEvent } from 'react'
import { usePasswordPrompt } from '../doc/session'
import { Button, Dialog, ProgressBar, TextInput } from '../ui'
import styles from './PasswordDialog.module.css'

export function PasswordDialog() {
  const request = usePasswordPrompt((s) => s.request)
  const [password, setPassword] = useState('')

  const form = useRef<HTMLFormElement>(null)
  const checking = request?.checking === true

  // The field was disabled while checking, so it has lost the focus.
  useEffect(() => {
    if (request && !request.checking) form.current?.querySelector('input')?.focus()
  }, [request])

  const cancel = (): void => {
    setPassword('')
    request?.cancel()
  }
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (!password || checking) return
    setPassword('')
    request?.answer(password)
  }

  return (
    <Dialog
      open={request !== null}
      onClose={cancel}
      title="Password required"
      actions={
        <>
          <Button label="Cancel" onClick={cancel} />
          <Button variant="primary" label="Open" type="submit" form="password-form" disabled={!password || checking} />
        </>
      }
    >
      <form ref={form} id="password-form" className={styles.form} onSubmit={submit}>
        <p className={styles.text}>
          <strong>{request?.name}</strong> is protected. Enter its password to open it.
        </p>
        <TextInput
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          disabled={checking}
          // Hidden as soon as another try is typed or being checked.
          error={request?.retry && !password && !checking ? 'Wrong password' : undefined}
        />
        {checking && <ProgressBar label="Checking password" />}
      </form>
    </Dialog>
  )
}
