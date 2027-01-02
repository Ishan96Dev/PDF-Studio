// Settings, keys and requests. Electron is handed in (see ai.ts), so that this
// can be tried with a fake network.
import { readFileSync } from 'node:fs'
import {
  isLocal,
  NVIDIA_MODEL,
  PROVIDER_IDS,
  runsHere,
  type AiChatResult,
  type AiImage,
  type AiMessage,
  type AiSettingsView,
  type Effort,
  type KeyStatus,
  type ProviderId
} from '../../shared/features/ai'
import { writeJson } from '../json'
import { baseOf, check, checkUrl, keyLooksRight, models, stream, type Fetch, type Target } from './ai-providers'

export type Secrets = {
  available(): boolean
  encrypt(text: string): Buffer
  decrypt(data: Buffer): string
}

export type AiDeps = { file: string; fetch: Fetch; secrets: Secrets; builtInKey(): string }

// `url` binds a custom key to the host it was given for.
type Stored = { data: string; hint: string; url?: string }

const EFFORTS: Effort[] = ['auto', 'off', 'low', 'medium', 'high']

type State = {
  provider: ProviderId
  mask: boolean
  effort: Effort
  customUrl: string
  models: Partial<Record<ProviderId, string>>
  keys: Partial<Record<ProviderId, Stored>>
  status: Partial<Record<ProviderId, KeyStatus>>
  // 'nvidia', …, or 'custom:<origin>'.
  accepted: string[]
}

const MAX_MESSAGES = 100
const MAX_TEXT = 1_000_000
const MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

const invalid = (what = 'request'): never => {
  throw new Error(`Invalid ${what}`)
}

const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : invalid()

const providerId = (value: unknown): ProviderId =>
  PROVIDER_IDS.includes(value as ProviderId) ? (value as ProviderId) : invalid('provider')

const modelName = (value: unknown): string =>
  typeof value === 'string' && value.length <= 200 && /^[\x21-\x7e]*$/.test(value.trim())
    ? value.trim()
    : invalid('model')

const origin = (url: string): string => (url ? new URL(url).origin : '')

function read(file: string): State {
  let saved: Partial<State> = {}
  try {
    saved = JSON.parse(readFileSync(file, 'utf8')) ?? {}
  } catch {
    // None yet, or damaged: start again.
  }
  return {
    provider: PROVIDER_IDS.includes(saved.provider!) ? saved.provider! : 'nvidia',
    mask: saved.mask !== false,
    effort: EFFORTS.includes(saved.effort!) ? saved.effort! : 'auto',
    customUrl: checkUrl(saved.customUrl) ?? '',
    models: saved.models ?? {},
    keys: saved.keys ?? {},
    status: saved.status ?? {},
    accepted: Array.isArray(saved.accepted) ? saved.accepted : []
  }
}

export function createAiService({ file, fetch, secrets, builtInKey }: AiDeps) {
  const running = new Map<string, AbortController>()
  const save = (state: State): void => writeJson(file, state)

  const modelOf = (state: State, provider: ProviderId): string =>
    state.models[provider] || (provider === 'nvidia' ? NVIDIA_MODEL : '')

  // The user's key, if it belongs to where the request is going.
  const ownKey = (state: State, provider: ProviderId): Stored | undefined => {
    const stored = state.keys[provider]
    if (!stored) return
    if (provider === 'custom' && stored.url !== origin(state.customUrl)) return
    return stored
  }

  function keyOf(state: State, provider: ProviderId): string {
    const stored = ownKey(state, provider)
    if (stored) {
      try {
        return secrets.decrypt(Buffer.from(stored.data, 'base64'))
      } catch {
        throw new Error('The saved key could not be read. Remove it and add it again.')
      }
    }
    return provider === 'nvidia' ? builtInKey() : ''
  }

  const noticeName = (state: State, provider: ProviderId): string =>
    provider === 'custom' ? `custom:${origin(state.customUrl)}` : provider

  function view(state = read(file)): AiSettingsView {
    const providers = Object.fromEntries(
      PROVIDER_IDS.map((provider) => {
        const own = ownKey(state, provider)
        const key = own ? 'user' : provider === 'nvidia' && builtInKey() ? 'built-in' : 'none'
        return [
          provider,
          {
            model: modelOf(state, provider),
            key,
            ...(own && { hint: own.hint }),
            ...(state.status[provider] && { status: state.status[provider] })
          }
        ]
      })
    ) as AiSettingsView['providers']
    return {
      provider: state.provider,
      mask: state.mask,
      effort: state.effort,
      customUrl: state.customUrl,
      accepted: PROVIDER_IDS.filter((p) => state.accepted.includes(noticeName(state, p))),
      providers
    }
  }

  const targetOf = (state: State, provider: ProviderId): Target => {
    const base = baseOf(provider, state.customUrl)
    if (!base) throw new Error('Enter the address first.')
    return { provider, base, key: keyOf(state, provider), model: modelOf(state, provider) }
  }

  function setUrl(state: State, value: unknown): void {
    const url = value === '' ? '' : checkUrl(value)
    if (url === null) throw new Error('Use an https address. http is allowed only for localhost and 127.0.0.1.')
    // What was learnt about the old address says nothing of the new one.
    if (url !== state.customUrl) delete state.status.custom
    state.customUrl = url
  }

  return {
    getSettings: async () => view(),

    setSettings: async (value: unknown) => {
      const patch = object(value)
      const state = read(file)
      if (patch.provider !== undefined) state.provider = providerId(patch.provider)
      if (patch.model !== undefined) {
        const { provider, model } = object(patch.model)
        state.models[providerId(provider)] = modelName(model)
      }
      if (patch.customUrl !== undefined) setUrl(state, patch.customUrl)
      if (patch.mask !== undefined) {
        if (typeof patch.mask !== 'boolean') invalid()
        state.mask = patch.mask as boolean
      }
      if (patch.effort !== undefined) {
        if (!EFFORTS.includes(patch.effort as Effort)) invalid()
        state.effort = patch.effort as Effort
      }
      if (patch.accept !== undefined) {
        const name = noticeName(state, providerId(patch.accept))
        if (!state.accepted.includes(name)) state.accepted.push(name)
      }
      save(state)
      return view(state)
    },

    testKey: async (value: unknown) => {
      const input = object(value)
      const provider = providerId(input.provider)
      let state = read(file)
      if (input.url !== undefined && provider === 'custom') setUrl(state, input.url)
      if (input.model !== undefined) state.models[provider] = modelName(input.model)
      if (input.key !== undefined && typeof input.key !== 'string') invalid('key')
      const given = (input.key as string | undefined)?.trim() ?? ''
      if (given && !keyLooksRight(provider, given)) {
        return { status: 'Invalid key' as const, saved: false, settings: view() }
      }
      if (given && !secrets.available()) {
        throw new Error("Windows can't encrypt the key right now, so it was not saved.")
      }
      const base = baseOf(provider, state.customUrl)
      if (!base) throw new Error('Enter the address first.')
      const key = given || keyOf(state, provider)
      if (!key && provider !== 'custom' && !isLocal(provider)) throw new Error('Add a key first.')
      const model = modelOf(state, provider)
      // The address and model are kept even if the check fails.
      save(state)
      const { status, error } = await check(fetch, { provider, base, key, model })

      // Read again: something may have changed meanwhile.
      state = read(file)
      const saved = !!given && status !== 'Invalid key'
      const unreachable = status === 'Could not reach provider'
      if (saved) {
        state.keys[provider] = {
          data: secrets.encrypt(given).toString('base64'),
          hint: `••••${given.length >= 12 ? given.slice(-4) : ''}`,
          ...(provider === 'custom' && { url: origin(base) })
        }
        state.status[provider] = unreachable ? 'Not verified' : status
        save(state)
      } else if (!given && !unreachable) {
        state.status[provider] = status
        save(state)
      }
      return { status, saved, settings: view(state), ...(error && { error }) }
    },

    removeKey: async (value: unknown) => {
      const provider = providerId(object(value).provider)
      const state = read(file)
      delete state.keys[provider]
      delete state.status[provider]
      save(state)
      return view(state)
    },

    listModels: async (value: unknown) => {
      const provider = providerId(object(value).provider)
      const state = read(file)
      if (!baseOf(provider, state.customUrl)) return { models: [] }
      const target = targetOf(state, provider)
      // NVIDIA's and OpenRouter's lists need no key, so none is sent.
      if (provider === 'nvidia' || provider === 'openrouter') target.key = ''
      else if (!target.key && provider !== 'custom' && !isLocal(provider)) return { models: [] }
      return models(fetch, target)
    },

    chat: async (value: unknown, send: (event: string, payload: unknown) => void): Promise<AiChatResult> => {
      const input = object(value)
      const { id, system } = input
      if (typeof id !== 'string' || !id || id.length > 100 || running.has(id)) invalid()
      if (typeof system !== 'string') invalid()
      const provider = providerId(input.provider)
      let total = (system as string).length
      const list = input.messages
      if (!Array.isArray(list) || !list.length || list.length > MAX_MESSAGES) invalid('messages')
      const messages: AiMessage[] = (list as unknown[]).map((item) => {
        const { role, text } = object(item)
        if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') invalid('message')
        total += (text as string).length
        return { role, text } as AiMessage
      })
      if (total > MAX_TEXT) throw new Error('That is too much text to send.')
      const pictures = input.images ?? []
      if (!Array.isArray(pictures) || pictures.length > MAX_IMAGES) invalid('images')
      const images: AiImage[] = (pictures as unknown[]).map((item) => {
        const { mediaType, data } = object(item)
        if (mediaType !== 'image/png' && mediaType !== 'image/jpeg') invalid('image')
        if (!(data instanceof Uint8Array) || data.byteLength > MAX_IMAGE_BYTES) invalid('image')
        return { mediaType, data } as AiImage
      })

      const { reasoning, effort } = input
      if (reasoning !== undefined && typeof reasoning !== 'boolean') invalid()
      if (effort !== undefined && !EFFORTS.includes(effort as Effort)) invalid()

      const { model, local } = input
      if (typeof model !== 'string' || (local !== undefined && typeof local !== 'boolean')) invalid()

      // Known to cancel from before the first wait, so that nothing is sent after it.
      const stop = new AbortController()
      running.set(id as string, stop)
      try {
        let state = read(file)
        // What stays on this PC needs no notice, but only its server can say so,
      // and is asked each time: a name shows nothing, and a model can be replaced.
        let here = false
        let unlisted: string | undefined
        if (isLocal(provider)) {
          const listed = await models(fetch, targetOf(state, provider))
          if (stop.signal.aborted) return { text: '', cancelled: true }
          here = runsHere(provider, model as string, listed.models.find((m) => m.id === model))
          unlisted = listed.error
          // Read again: something may have changed meanwhile.
          state = read(file)
        }
        if (modelOf(state, provider) !== model) throw new Error('The model was changed. Ask again.')
        if (provider === 'custom' && input.origin !== origin(state.customUrl)) {
          throw new Error('The address was changed. Ask again.')
        }
        if (local && !here) {
          throw new Error(unlisted ?? 'This model is no longer known to run on this PC, so nothing was sent. Ask again.')
        }
        if (!here && !state.accepted.includes(noticeName(state, provider))) {
          throw new Error(unlisted ?? 'Accept the notice first.')
        }
        const target = targetOf(state, provider)
        if (!target.key && provider !== 'custom' && !isLocal(provider)) throw new Error('Add a key in AI settings first.')
        if (!target.model) throw new Error('Choose a model first.')

        const asked = {
          system: system as string,
          messages,
          images,
          reasoning: reasoning as boolean | undefined,
          effort: effort as Effort | undefined
        }
        const result = await stream(fetch, target, asked, stop.signal, (text, thinking) =>
          send('chunk', { id, text, ...(thinking && { thinking }) })
        )
        const status = result.error ? result.status : result.cancelled ? undefined : 'Active'
        // A network that is down says nothing of the key.
        if (status && status !== 'Could not reach provider') {
          const now = read(file)
          if (now.status[provider] !== status) {
            now.status[provider] = status
            save(now)
          }
        }
        return result
      } finally {
        running.delete(id as string)
      }
    },

    cancel: async (value: unknown) => {
      const { id } = object(value)
      if (typeof id === 'string') running.get(id)?.abort()
    }
  }
}

export type AiService = ReturnType<typeof createAiService>
