// What the page may ask of the main process for the ai area. All network calls
// are made there, and no key ever comes back from it.
export const PROVIDER_IDS = ['nvidia', 'anthropic', 'openai', 'openrouter', 'google', 'custom'] as const

export type ProviderId = (typeof PROVIDER_IDS)[number]

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  nvidia: 'NVIDIA',
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  google: 'Google Gemini',
  custom: 'Custom address'
}

export const NVIDIA_MODEL = 'qwen/qwen4-35b-a3b'

export type KeyStatus =
  | 'Active'
  | 'Invalid key'
  | 'No credit or quota'
  | 'Rate limited'
  | 'No access to this model'
  | 'Could not reach provider'
  | 'Not verified'

export type ProviderView = {
  model: string
  key: 'user' | 'built-in' | 'none'
  // The last characters of the user's key, masked.
  hint?: string
  status?: KeyStatus
}

export type AiSettingsView = {
  provider: ProviderId
  // Sensitive items are replaced before sending.
  mask: boolean
  // The custom OpenAI-compatible address, '' if none.
  customUrl: string
  // Providers whose first-use notice the user has accepted.
  accepted: ProviderId[]
  providers: Record<ProviderId, ProviderView>
}

export type AiSettingsPatch = {
  provider?: ProviderId
  model?: { provider: ProviderId; model: string }
  customUrl?: string
  mask?: boolean
  accept?: ProviderId
}

export type AiImage = { mediaType: 'image/png' | 'image/jpeg'; data: Uint8Array }

export type AiMessage = { role: 'user' | 'assistant'; text: string }

export type AiChatRequest = {
  // Names the request in the 'chunk' events and in cancel.
  id: string
  // As the panel names it; the model and key are the stored ones.
  provider: ProviderId
  system: string
  messages: AiMessage[]
  // Page images, sent with the last message.
  images?: AiImage[]
}

export type AiChatResult = { text: string; cancelled?: boolean; status?: KeyStatus; error?: string }

// The 'chunk' event.
export type AiChunk = { id: string; text: string }

export interface AiApi {
  getSettings(): Promise<AiSettingsView>
  setSettings(patch: AiSettingsPatch): Promise<AiSettingsView>
  // Without a key, checks the one in use.
  testKey(input: {
    provider: ProviderId
    key?: string
    model?: string
    url?: string
  }): Promise<{ status: KeyStatus; saved: boolean; settings: AiSettingsView }>
  removeKey(input: { provider: ProviderId }): Promise<AiSettingsView>
  listModels(input: { provider: ProviderId }): Promise<{ models: string[]; error?: string }>
  chat(request: AiChatRequest): Promise<AiChatResult>
  cancel(input: { id: string }): Promise<void>
}

export const aiMethods: Record<keyof AiApi, true> = {
  getSettings: true,
  setSettings: true,
  testKey: true,
  removeKey: true,
  listModels: true,
  chat: true,
  cancel: true
}
