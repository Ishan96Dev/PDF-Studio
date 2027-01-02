// The provider and model, from each provider's own list.
import { RefreshCw } from 'lucide-react'
import { useEffect } from 'react'
import {
  isLocal,
  PROVIDER_IDS,
  PROVIDER_NAMES,
  type AiSettingsView,
  type Effort,
  type ModelInfo,
  type ProviderId
} from '../../../../shared/features/ai'
import { IconButton, Select, TextInput } from '../../ui'
import styles from './ai.module.css'
import { ModelLogo, ProviderLogo } from './logos'
import { Picker } from './Picker'
import picker from './picker.module.css'
import { Tags } from './Tags'
import { changeSettings, loadModels, report, useAi } from './store'
import { useDraft } from './useDraft'

type Filter = 'free' | 'reasoning' | 'vision' | 'ocr' | 'agent'

const FILTERS: [Filter, string, (model: ModelInfo) => boolean][] = [
  ['free', 'Free', (m) => m.price === 'free-endpoint' || m.price === 'free-tier' || m.price === 'local'],
  ['reasoning', 'Reasoning', (m) => !!m.reasoning],
  ['vision', 'Vision', (m) => !!m.vision],
  ['ocr', 'OCR', (m) => !!m.ocr],
  ['agent', 'Agent', (m) => !!m.agent]
]

// NVIDIA's list is cut to its free endpoints until all are asked for.
export function visibleModels(
  provider: ProviderId,
  list: ModelInfo[],
  filters: readonly Filter[],
  showAll: boolean
): ModelInfo[] {
  return list
    .filter(
      (model) =>
        (provider !== 'nvidia' || showAll || model.price === 'free-endpoint') &&
        FILTERS.every(([id, , test]) => !filters.includes(id) || test(model))
    )
    // Those that did not answer go last.
    .sort((a, b) => Number(!!a.busy) - Number(!!b.busy))
}

const EFFORT_NAMES: Record<Effort, string> = { auto: 'Automatic', off: 'Off', low: 'Low', medium: 'Medium', high: 'High' }

function Filters({ provider }: { provider: ProviderId }) {
  const filters = useAi((s) => s.filters)
  const showAll = useAi((s) => s.showAll)
  const chip = (label: string, on: boolean, toggle: () => void) => (
    <button key={label} type="button" className={picker.chip} aria-pressed={on} onClick={toggle}>
      {label}
    </button>
  )
  return (
    <div className={picker.chips} role="group" aria-label="Filter models">
      {FILTERS.map(([id, label]) =>
        chip(label, filters.includes(id), () =>
          useAi.setState({ filters: filters.includes(id) ? filters.filter((f) => f !== id) : [...filters, id] })
        )
      )}
      {provider === 'nvidia' && chip('Show all', showAll, () => useAi.setState({ showAll: !showAll }))}
    </div>
  )
}

export function ModelPicker({ settings, disabled }: { settings: AiSettingsView; disabled?: boolean }) {
  const { provider, customUrl, effort } = settings
  const { model, key } = settings.providers[provider]
  const listed = useAi((s) => s.models[provider])
  const filters = useAi((s) => s.filters)
  const showAll = useAi((s) => s.showAll)
  const draft = useDraft(model)

  // Asked again when what it depends on changes.
  useEffect(() => void loadModels(provider), [provider, customUrl, key])

  const list = listed?.list ?? []
  const info = list.find((m) => m.id === model)
  const row = (m: ModelInfo) => ({
    value: m.id,
    label: m.id,
    icon: <ModelLogo model={m.id} />,
    tags: <Tags model={m} />
  })
  const chooseModel = (next: string): void => void changeSettings({ model: { provider, model: next } }).catch(report)
  const provided = (id: ProviderId) => ({ value: id, label: PROVIDER_NAMES[id], icon: <ProviderLogo provider={id} /> })
  return (
    <>
      <Picker
        label="Provider"
        value={provider}
        shown={provided(provider)}
        rows={PROVIDER_IDS.map(provided)}
        disabled={disabled}
        onChange={(next) => void changeSettings({ provider: next as ProviderId }).catch(report)}
      />
      <div className={styles.model}>
        {list.length ? (
          <Picker
            label="Model"
            value={model}
            shown={{ value: model, label: model || 'Choose a model', icon: <ModelLogo model={model} /> }}
            rows={visibleModels(provider, list, filters, showAll).map(row)}
            disabled={disabled}
            searchable
            controls={<Filters provider={provider} />}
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
        <IconButton
          label="Refresh models"
          icon={<RefreshCw />}
          disabled={disabled || listed?.loading}
          onClick={() => void loadModels(provider)}
        />
      </div>
      {info && <Tags model={info} />}
      {listed?.error && (
        <p className={styles.warning} role="status">
          {listed.error}
        </p>
      )}
      {isLocal(provider) && listed && !listed.loading && !listed.error && !list.length && (
        <p className={styles.warning}>No models are installed yet. Add one, then press Refresh.</p>
      )}
      {info?.efforts && (
        <Select
          label="Reasoning"
          value={effort === 'auto' || info.efforts.includes(effort) ? effort : 'auto'}
          disabled={disabled}
          options={(['auto', ...info.efforts] as Effort[]).map((value) => ({ value, label: EFFORT_NAMES[value] }))}
          onChange={(next) => void changeSettings({ effort: next as Effort }).catch(report)}
        />
      )}
    </>
  )
}
