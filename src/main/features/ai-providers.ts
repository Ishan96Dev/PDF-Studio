// How each provider is asked, and how its answers are read. Nothing here keeps
// or logs a key, and no provider's own error text is passed on.
import type { AiImage, AiMessage, KeyStatus, ProviderId } from '../../shared/features/ai'

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export type Target = { provider: ProviderId; base: string; key: string; model: string }

const BASES: Record<Exclude<ProviderId, 'custom'>, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta'
}

// A custom address in normal form, or null: https, or http on this PC only.
export function checkUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(value.trim())
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
    if (url.username || url.password || url.search || url.hash) return null
    return url.href.replace(/\/+$/, '')
  } catch {
    return null
  }
}

export const baseOf = (provider: ProviderId, customUrl: string): string =>
  provider === 'custom' ? customUrl : BASES[provider]

const PREFIX: Partial<Record<ProviderId, RegExp>> = {
  nvidia: /^nvapi-/,
  anthropic: /^sk-ant-/,
  openai: /^sk-/,
  openrouter: /^sk-or-/
}

export function keyLooksRight(provider: ProviderId, key: string): boolean {
  // Printable, without spaces.
  if (!/^[\x21-\x7e]{1,512}$/.test(key)) return false
  if (provider === 'custom') return true
  return key.length >= 16 && (PREFIX[provider]?.test(key) ?? true)
}

function headers({ provider, key }: Target): Record<string, string> {
  const out: Record<string, string> = { 'content-type': 'application/json' }
  if (provider === 'anthropic') out['anthropic-version'] = '2023-06-01'
  if (!key) return out
  if (provider === 'anthropic') out['x-api-key'] = key
  else if (provider === 'google') out['x-goog-api-key'] = key
  else out.authorization = `Bearer ${key}`
  return out
}

// Never follows a redirect: it could take the key to another host.
const init = (target: Target, signal: AbortSignal, body?: unknown): RequestInit => ({
  method: body === undefined ? 'GET' : 'POST',
  headers: headers(target),
  body: body === undefined ? undefined : JSON.stringify(body),
  redirect: 'error',
  credentials: 'omit',
  signal
})

// What an error answer means. `body` is looked at, never shown.
export function classify(provider: ProviderId, status: number, body: string): KeyStatus {
  const text = body.toLowerCase()
  const noCredit = /insufficient_quota|insufficient credit|credit balance|billing|exceeded your current quota/.test(text)
  if (status === 401) return 'Invalid key'
  if (status === 402) return 'No credit or quota'
  if (status === 429) return noCredit ? 'No credit or quota' : 'Rate limited'
  if (/api key not valid|api_key_invalid|invalid api key|incorrect api key/.test(text)) return 'Invalid key'
  if (noCredit) return 'No credit or quota'
  if (status === 403) {
    // NVIDIA answers a wrong key with this.
    return provider === 'nvidia' && /authorization failed/.test(text) ? 'Invalid key' : 'No access to this model'
  }
  if (status === 404) return 'No access to this model'
  if (status >= 500 || status === 408) return 'Could not reach provider'
  if (status === 400 && /model.{0,80}(not found|does not exist|not supported|invalid)|invalid model/.test(text)) {
    return 'No access to this model'
  }
  return 'Not verified'
}

const CHECK_TIME = 30_000

const checkSignal = (): AbortSignal => AbortSignal.timeout(CHECK_TIME)

const base64 = (data: Uint8Array): string => Buffer.from(data).toString('base64')

const dataUrl = ({ mediaType, data }: AiImage): string => `data:${mediaType};base64,${base64(data)}`

type Ask = { system: string; messages: AiMessage[]; images: AiImage[]; maxTokens: number; stream: boolean }

function request(target: Target, ask: Ask): { url: string; body: unknown } {
  const { provider, base, model } = target
  const { system, messages, images, maxTokens, stream } = ask
  const last = messages.length - 1
  const withImages = (i: number): boolean => i === last && images.length > 0
  if (provider === 'anthropic') {
    return {
      url: `${base}/messages`,
      body: {
        model,
        max_tokens: maxTokens,
        ...(system && { system }),
        ...(stream && { stream }),
        messages: messages.map(({ role, text }, i) => ({
          role,
          content: withImages(i)
            ? [
                ...images.map(({ mediaType, data }) => ({
                  type: 'image',
                  source: { type: 'base64', media_type: mediaType, data: base64(data) }
                })),
                { type: 'text', text }
              ]
            : text
        }))
      }
    }
  }
  if (provider === 'google') {
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent'
    return {
      url: `${base}/models/${encodeURIComponent(model)}:${method}`,
      body: {
        ...(system && { systemInstruction: { parts: [{ text: system }] } }),
        generationConfig: { maxOutputTokens: maxTokens },
        contents: messages.map(({ role, text }, i) => ({
          role: role === 'assistant' ? 'model' : 'user',
          parts: [
            { text },
            ...(withImages(i)
              ? images.map(({ mediaType, data }) => ({ inlineData: { mimeType: mediaType, data: base64(data) } }))
              : [])
          ]
        }))
      }
    }
  }
  return {
    url: `${base}/chat/completions`,
    body: {
      model,
      [provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
      ...(stream && { stream }),
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        ...messages.map(({ role, text }, i) => ({
          role,
          content: withImages(i)
            ? [
                { type: 'text', text },
                ...images.map((image) => ({ type: 'image_url', image_url: { url: dataUrl(image) } }))
              ]
            : text
        }))
      ]
    }
  }
}

// Is the key accepted, and then can it run the model? The second costs one token.
export async function check(fetch: Fetch, target: Target): Promise<KeyStatus> {
  try {
    // NVIDIA's model list answers without a key, so it shows nothing; OpenRouter's
    // too, but it has a page about the key itself.
    const { provider, base } = target
    if (provider !== 'nvidia' && provider !== 'custom') {
      const url = provider === 'openrouter' ? `${base}/key` : `${base}/models`
      const answer = await fetch(url, init(target, checkSignal()))
      if (!answer.ok) return classify(provider, answer.status, await answer.text())
    }
    // No model chosen yet: accepted is all that can be said.
    if (!target.model) return 'Not verified'
    const { url, body } = request(target, {
      system: '',
      messages: [{ role: 'user', text: 'Hi' }],
      images: [],
      maxTokens: 1,
      stream: false
    })
    const answer = await fetch(url, init(target, checkSignal(), body))
    if (answer.ok) return 'Active'
    const text = await answer.text()
    // It ran, and one token was not enough for it to finish.
    if (answer.status === 400 && /max_tokens|max_completion_tokens|output limit/i.test(text)) return 'Active'
    return classify(provider, answer.status, text)
  } catch {
    return 'Could not reach provider'
  }
}

export async function models(fetch: Fetch, target: Target): Promise<{ models: string[]; error?: string }> {
  const { provider, base } = target
  const query = provider === 'anthropic' ? '?limit=1000' : provider === 'google' ? '?pageSize=1000' : ''
  try {
    const answer = await fetch(`${base}/models${query}`, init(target, checkSignal()))
    if (!answer.ok) return { models: [], error: classify(provider, answer.status, await answer.text()) }
    const body = (await answer.json()) as {
      data?: { id?: unknown }[]
      models?: { name?: unknown; supportedGenerationMethods?: string[] }[]
    }
    const names =
      provider === 'google'
        ? (body.models ?? [])
            .filter((m) => m.supportedGenerationMethods?.includes('generateContent') ?? true)
            .map((m) => (typeof m.name === 'string' ? m.name.replace(/^models\//, '') : ''))
        : (body.data ?? []).map((m) => (typeof m.id === 'string' ? m.id : ''))
    return { models: [...new Set(names.filter((n) => n && n.length <= 200))].sort().slice(0, 2000) }
  } catch {
    return { models: [], error: 'Could not reach provider' }
  }
}

// The text a streamed event adds.
function delta(provider: ProviderId, event: any): string {
  if (event?.error || event?.type === 'error') throw new StreamError(JSON.stringify(event.error ?? event))
  if (provider === 'anthropic') return (event?.type === 'content_block_delta' && event.delta?.text) || ''
  if (provider === 'google') {
    const parts: { text?: string; thought?: boolean }[] = event?.candidates?.[0]?.content?.parts ?? []
    return parts.map((p) => (p.thought ? '' : (p.text ?? ''))).join('')
  }
  const content = event?.choices?.[0]?.delta?.content
  return typeof content === 'string' ? content : ''
}

class StreamError extends Error {}

const SAID: Record<KeyStatus, string> = {
  Active: '',
  'Invalid key': 'The provider did not accept the key.',
  'No credit or quota': 'The key has no credit or quota left.',
  'Rate limited': 'Too many requests. Wait a moment and try again.',
  'No access to this model': 'This key cannot use this model. Choose another.',
  'Could not reach provider': 'The provider could not be reached.',
  'Not verified': 'The provider could not answer this request.'
}

const TOO_LONG = 'That is too much text for this model. Choose fewer pages.'

export type Failure = { status?: KeyStatus; error: string }

const failure = (provider: ProviderId, status: number, body: string): Failure => {
  if (status === 413 || /context.{0,20}(length|window)|too long|maximum.{0,20}tokens/i.test(body)) return { error: TOO_LONG }
  const kind = classify(provider, status, body)
  return { status: kind === 'Not verified' ? undefined : kind, error: SAID[kind] }
}

// Longer than this with nothing arriving, and the answer is given up on.
const IDLE_TIME = 120_000
const MAX_ANSWER = 1_000_000

// Streams an answer to `onText`. Stops, without failing, when `stop` aborts.
export async function stream(
  fetch: Fetch,
  target: Target,
  ask: Omit<Ask, 'stream' | 'maxTokens'>,
  stop: AbortSignal,
  onText: (text: string) => void
): Promise<{ text: string; cancelled?: boolean } & Partial<Failure>> {
  const { url, body } = request(target, { ...ask, maxTokens: 4096, stream: true })
  const idle = new AbortController()
  const signal = AbortSignal.any([stop, idle.signal])
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => idle.abort(), IDLE_TIME)
  }
  let text = ''
  try {
    wait()
    const answer = await fetch(url, init(target, signal, body))
    if (!answer.ok || !answer.body) return { text, ...failure(target.provider, answer.status, await answer.text()) }
    const reader = answer.body.getReader()
    const decoder = new TextDecoder()
    let held = ''
    const take = (line: string): void => {
      if (!line.startsWith('data:')) return
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') return
      let event: unknown
      try {
        event = JSON.parse(data)
      } catch {
        return
      }
      const more = delta(target.provider, event)
      if (!more || text.length >= MAX_ANSWER) return
      text += more
      onText(more)
    }
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      wait()
      held += decoder.decode(value, { stream: true })
      const lines = held.split('\n')
      held = lines.pop()!
      lines.forEach(take)
    }
    take(held + decoder.decode())
    return text ? { text } : { text, error: 'The model returned no text.' }
  } catch (error) {
    if (stop.aborted) return { text, cancelled: true }
    if (error instanceof StreamError) {
      const kind = classify(target.provider, 400, error.message)
      return { text, error: SAID[kind] }
    }
    return { text, status: 'Could not reach provider', error: SAID['Could not reach provider'] }
  } finally {
    clearTimeout(timer)
  }
}
