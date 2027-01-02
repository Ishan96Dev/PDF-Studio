// What the page may ask of the main process for the ai area. All network calls
// are made there, and no key ever comes back from it.
export const PROVIDER_IDS = [
  'nvidia',
  'anthropic',
  'openai',
  'openrouter',
  'google',
  'ollama',
  'lmstudio',
  'custom'
] as const

export type ProviderId = (typeof PROVIDER_IDS)[number]

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  nvidia: 'NVIDIA',
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  google: 'Google Gemini',
  ollama: 'Ollama (on this PC)',
  lmstudio: 'LM Studio (on this PC)',
  custom: 'Custom address'
}

// Servers on this PC. They need no key, and are only ever asked over loopback.
export const isLocal = (provider: ProviderId): boolean => provider === 'ollama' || provider === 'lmstudio'

// A model Ollama runs on its own servers rather than on this PC.
export const isCloudModel = (model: string): boolean => /[:-]cloud$/i.test(model)

// Whether text for this model stays on this PC: only when its own server lists it
// as running here. Anything unknown is treated as going elsewhere. The page and
// the main process both decide with this.
export function runsHere(provider: ProviderId, model: string, info: ModelInfo | undefined): boolean {
  return isLocal(provider) && info?.id === model && info.price === 'local' && !info.cloud && !isCloudModel(model)
}

// How much a model is asked to think. 'auto' leaves it to the model.
export type Effort = 'auto' | 'off' | 'low' | 'medium' | 'high'

export type Price = 'free-endpoint' | 'free-tier' | 'paid' | 'local'

// A model and what is known about it. A missing tag means unknown, never "no".
export type ModelInfo = {
  id: string
  price?: Price
  reasoning?: boolean
  vision?: boolean
  ocr?: boolean
  // Can plan changes to the document in Agent mode: it calls tools.
  agent?: boolean
  // Runs on a server, though it is reached through a local program.
  cloud?: boolean
  // Did not answer when last checked.
  busy?: boolean
  // The reasoning settings the provider accepts for it.
  efforts?: Effort[]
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
  effort: Effort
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
  effort?: Effort
  accept?: ProviderId
}

export type AiImage = { mediaType: 'image/png' | 'image/jpeg'; data: Uint8Array }

export type AiMessage = { role: 'user' | 'assistant'; text: string }

export type AiChatRequest = {
  // Names the request in the 'chunk' events and in cancel.
  id: string
  // As the panel names it; the model and key are the stored ones.
  provider: ProviderId
  // The model the text was made ready for; another one is refused.
  model: string
  // It was made ready, unmasked and without the notice, for a model on this PC.
  local?: boolean
  // For a custom address: where the notice said the text would go.
  origin?: string
  system: string
  messages: AiMessage[]
  // Page images, sent with the last message.
  images?: AiImage[]
  // The model thinks before answering: ask for the thinking to be shown.
  reasoning?: boolean
  effort?: Effort
}

export type AiChatResult = { text: string; cancelled?: boolean; status?: KeyStatus; error?: string }

// The 'chunk' event.
export type AiChunk = { id: string; text: string; thinking?: boolean }

export interface AiApi {
  getSettings(): Promise<AiSettingsView>
  setSettings(patch: AiSettingsPatch): Promise<AiSettingsView>
  // Without a key, checks the one in use.
  testKey(input: {
    provider: ProviderId
    key?: string
    model?: string
    url?: string
  }): Promise<{ status: KeyStatus; saved: boolean; settings: AiSettingsView; error?: string }>
  removeKey(input: { provider: ProviderId }): Promise<AiSettingsView>
  listModels(input: { provider: ProviderId }): Promise<{ models: ModelInfo[]; error?: string }>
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
