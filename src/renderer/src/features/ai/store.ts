// The settings as the main process tells them, and what has been asked of each
// open document. Kept here so that closing the panel loses nothing.
import { create } from 'zustand'
import type { AiSettingsPatch, AiSettingsView, ProviderId } from '../../../../shared/features/ai'
import { toast } from '../../ui/Toast'
import type { Masker } from './mask'

export type Turn = { role: 'user' | 'assistant'; text: string; error?: string }

export type Chat = {
  turns: Turn[]
  summary?: Turn
  busy?: 'ask' | 'summary'
  // What is being done, or what was sent.
  note?: string
  stop?: AbortController
  // One for the conversation, so that a value keeps its placeholder.
  masker?: Masker
}

const EMPTY: Chat = { turns: [] }

export const useAi = create<{
  settings?: AiSettingsView
  models: Partial<Record<ProviderId, { list: string[]; loading: boolean; error?: string }>>
  chats: Record<string, Chat>
  settingsOpen: boolean
}>(() => ({ models: {}, chats: {}, settingsOpen: false }))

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
  const set = (value: { list: string[]; loading: boolean; error?: string }): void =>
    useAi.setState(({ models }) => ({ models: { ...models, [provider]: value } }))
  set({ list: useAi.getState().models[provider]?.list ?? [], loading: true })
  try {
    const { models, error } = await window.studio.ai.listModels({ provider })
    set({ list: models, loading: false, error })
  } catch (error) {
    console.error(error)
    set({ list: [], loading: false })
  }
}

export const openSettings = (): void => useAi.setState({ settingsOpen: true })
