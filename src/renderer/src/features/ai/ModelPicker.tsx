// The provider and model, from each provider's own list.
import { useEffect } from 'react'
import { PROVIDER_IDS, PROVIDER_NAMES, type AiSettingsView, type ProviderId } from '../../../../shared/features/ai'
import { Select, TextInput } from '../../ui'
import { useDraft } from './useDraft'
import { changeSettings, loadModels, report, useAi } from './store'

export function ModelPicker({ settings, disabled }: { settings: AiSettingsView; disabled?: boolean }) {
  const { provider, customUrl } = settings
  const { model, key } = settings.providers[provider]
  const listed = useAi((s) => s.models[provider])
  const draft = useDraft(model)

  // Asked again when what it depends on changes.
  useEffect(() => void loadModels(provider), [provider, customUrl, key])

  const options = [...new Set([model, ...(listed?.list ?? [])])].filter(Boolean)
  const chooseModel = (next: string): void => void changeSettings({ model: { provider, model: next } }).catch(report)
  return (
    <>
      <Select
        label="Provider"
        value={provider}
        disabled={disabled}
        options={PROVIDER_IDS.map((id) => ({ value: id, label: PROVIDER_NAMES[id] }))}
        onChange={(next) => void changeSettings({ provider: next as ProviderId }).catch(report)}
      />
      {listed?.list.length ? (
        <Select
          label="Model"
          value={model}
          disabled={disabled}
          options={options.map((name) => ({ value: name, label: name }))}
          onChange={chooseModel}
        />
      ) : (
        // No list to choose from: the name is typed.
        <div
          onBlur={() => draft.value.trim() !== model && chooseModel(draft.value.trim())}
          onKeyDown={(e) => e.key === 'Enter' && chooseModel(draft.value.trim())}
        >
          <TextInput label="Model" value={draft.value} onChange={draft.set} disabled={disabled || listed?.loading} />
        </div>
      )}
    </>
  )
}
