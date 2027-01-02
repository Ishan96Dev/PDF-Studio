// The settings as the main process tells them, and what has been asked of each
// open document. Kept here so that closing the panel loses nothing.
import { create } from 'zustand'
import {
  isCloudModel,
  isLocal,
  type AiSettingsPatch,
  type AiSettingsView,
  type ModelInfo,
  type ProviderId
} from '../../../../shared/features/ai'
import { toast } from '../../ui/Toast'
import type { Plan } from './agent'
import type { Done } from './agentRun'
import type { Masker } from './mask'

// Changes proposed in Agent mode, and what became of them.
export type Proposal = Plan & {
  revision: number
  state: 'offered' | 'doing' | 'done' | 'dropped'
  done?: Done[]
}

export type Turn = { role: 'user' | 'assistant'; text: string; thinking?: string; error?: string; plan?: Proposal }

type Listed = { list: ModelInfo[]; loading: boolean; error?: string }

export type Chat = {
  turns: Turn[]
  summary?: Turn
  busy?: 'ask' | 'summary'
  // What is being done, or what was sent.
  note?: string
  stop?: AbortController
  // One for the conversation, so that a value keeps its placeholder.
  masker?: Masker
  // Text a model read off scanned pages, by page, for this revision.
  scanned?: { revision: number; pages: Record<number, string> }
}

const EMPTY: Chat = { turns: [] }

export const useAi = create<{
  settings?: AiSettingsView
  models: Partial<Record<ProviderId, Listed>>
  // What the model list is narrowed to.
  filters: ('free' | 'reasoning' | 'vision' | 'ocr' | 'agent')[]
  // Ask may propose changes to the document.
  agent: boolean
  showAll: boolean
  chats: Record<string, Chat>
  settingsOpen: boolean
}>(() => ({ models: {}, filters: [], agent: false, showAll: false, chats: {}, settingsOpen: false }))

export const chatOf = (id: string): Chat => useAi.getState().chats[id] ?? EMPTY
export const useChat = (id: string): Chat => useAi((s) => s.chats[id] ?? EMPTY)

export const patchChat = (id: string, changes: Partial<Chat>): void =>
  useAi.setState(({ chats }) => ({ chats: { ...chats, [id]: { ...(chats[id] ?? EMPTY), ...changes } } }))

export const dropChat = (id: string): void => {
  useAi.getState().chats[id]?.stop?.abort()
  useAi.setState(({ chats }) => {
    const { [id]: _, ...rest } = chats
    return { chats: rest }
  })
}

export const report = (error: unknown): void => {
  console.error(error)
  toast(error instanceof Error ? error.message : 'That did not work.', 'error')
}

export const setSettings = (settings: AiSettingsView): void => useAi.setState({ settings })

export async function loadSettings(): Promise<void> {
  setSettings(await window.studio.ai.getSettings())
}

export async function changeSettings(patch: AiSettingsPatch): Promise<void> {
  setSettings(await window.studio.ai.setSettings(patch))
}

export async function loadModels(provider: ProviderId): Promise<void> {
  const set = (value: Listed): void => useAi.setState(({ models }) => ({ models: { ...models, [provider]: value } }))
  set({ list: useAi.getState().models[provider]?.list ?? [], loading: true })
  try {
    const { models, error } = await window.studio.ai.listModels({ provider })
    set({ list: models, loading: false, error })
    // A local server's first model on this PC is taken if none was chosen.
    const settings = useAi.getState().settings
    const first = models.find((model) => !model.cloud && !isCloudModel(model.id))
    if (isLocal(provider) && first && settings && !settings.providers[provider].model) {
      await changeSettings({ model: { provider, model: first.id } })
    }
  } catch (error) {
    console.error(error)
    set({ list: [], loading: false, error: 'The list of models could not be read.' })
  }
}

// What is known about the model in use.
export function modelInfo(settings: AiSettingsView): ModelInfo | undefined {
  const { provider } = settings
  return useAi.getState().models[provider]?.list.find((model) => model.id === settings.providers[provider].model)
}

// Finds the models on this PC, once, when the app starts.
export async function discoverLocal(): Promise<void> {
  await loadSettings()
  await Promise.all([loadModels('ollama'), loadModels('lmstudio')])
}

export const openSettings = (): void => useAi.setState({ settingsOpen: true })
