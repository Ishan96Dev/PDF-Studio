// Provider, model and key. A key goes to the main process once and never comes
// back; only its last characters are shown.
import { useEffect, useState } from 'react'
import { isLocal, type AiSettingsView, type KeyStatus } from '../../../../shared/features/ai'
import { Button, Dialog, TextInput, Toggle, toast } from '../../ui'
import styles from './ai.module.css'
import { ModelPicker } from './ModelPicker'
import { changeSettings, loadModels, loadSettings, report, setSettings, useAi } from './store'
import { useDraft } from './useDraft'

function keyText(settings: AiSettingsView): string {
  const { key, hint } = settings.providers[settings.provider]
  if (key === 'user') return `Your key ${hint}`
  if (key === 'built-in') return 'Using the built-in key'
  if (isLocal(settings.provider)) return 'No key needed, unless its server asks for an API token.'
  return settings.provider === 'custom' ? 'No key. Local servers often need none.' : 'No key yet'
}

function Form({ settings }: { settings: AiSettingsView }) {
  const { provider, customUrl } = settings
  const { key, status } = settings.providers[provider]
  const [typed, setTyped] = useState('')
  const url = useDraft(customUrl)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<KeyStatus>()
  const [why, setWhy] = useState<string>()

  // One provider's key and result are nothing to another.
  useEffect(() => {
    setTyped('')
    setResult(undefined)
    setWhy(undefined)
  }, [provider])

  const saveUrl = (): void => {
    if (url.value.trim() !== customUrl) void changeSettings({ customUrl: url.value.trim() }).catch(report)
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setResult(undefined)
    setWhy(undefined)
    try {
      const answer = await window.studio.ai.testKey({
        provider,
        key: typed.trim() || undefined,
        url: provider === 'custom' ? url.value.trim() : undefined
      })
      setSettings(answer.settings)
      setResult(answer.status)
      setWhy(answer.error)
      if (answer.saved) {
        setTyped('')
        toast('Key saved.', 'success')
      }
    } catch (error) {
      report(error)
    } finally {
      setTesting(false)
    }
  }

  const shown = result ?? status
  return (
    <div className={styles.form}>
      {provider === 'custom' && (
        <div onBlur={saveUrl}>
          <TextInput label="Address (OpenAI-compatible)" value={url.value} onChange={url.set} />
        </div>
      )}
      <ModelPicker settings={settings} disabled={testing} />
      <TextInput label="API key" type="password" value={typed} onChange={setTyped} disabled={testing} />
      <p className={styles.muted}>{keyText(settings)}</p>
      {shown && (
        <p className={shown === 'Active' ? styles.good : styles.warning} role="status">
          {shown}
        </p>
      )}
      {why && <p className={styles.warning}>{why}</p>}
      <div className={styles.row}>
        <Button
          label={testing ? 'Testing' : typed.trim() ? 'Test and save' : 'Test'}
          variant="primary"
          disabled={testing || (!typed.trim() && key === 'none' && provider !== 'custom' && !isLocal(provider))}
          onClick={() => {
            void test()
            if (isLocal(provider)) void loadModels(provider)
          }}
        />
        {key === 'user' && (
          <Button
            label="Remove key"
            disabled={testing}
            onClick={() =>
              void window.studio.ai
                .removeKey({ provider })
                .then((next) => {
                  setSettings(next)
                  setResult(undefined)
                })
                .catch(report)
            }
          />
        )}
      </div>
      <Toggle
        label="Hide sensitive items before sending"
        checked={settings.mask}
        onChange={(mask) => void changeSettings({ mask }).catch(report)}
      />
      <p className={styles.muted}>
        Your keys are encrypted for your Windows user. A test sends a one-token request, which may cost a tiny amount.
      </p>
    </div>
  )
}

export function SettingsDialog() {
  const open = useAi((s) => s.settingsOpen)
  const settings = useAi((s) => s.settings)
  const close = (): void => useAi.setState({ settingsOpen: false })
  useEffect(() => {
    if (open) void loadSettings().catch(report)
  }, [open])
  return (
    <Dialog open={open} onClose={close} title="AI settings" actions={<Button label="Done" onClick={close} />}>
      {settings && <Form settings={settings} />}
    </Dialog>
  )
}
