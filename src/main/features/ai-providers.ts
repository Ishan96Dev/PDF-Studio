// How each provider is asked, and how its answers are read. Nothing here keeps
// or logs a key, and no provider's own error text is passed on.
import {
  isLocal,
  type AiImage,
  type AiMessage,
  type Effort,
  type KeyStatus,
  type ModelInfo,
  type ProviderId
} from '../../shared/features/ai'
import { classify, detail, failure, noAnswer, unreachable, type Failure } from './ai-errors'
import { readModels } from './ai-models'

export type { Failure }


export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export type Target = { provider: ProviderId; base: string; key: string; model: string }

const BASES: Record<Exclude<ProviderId, 'custom'>, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  // Loopback only, by number: a name could be pointed elsewhere.
  ollama: 'http://127.0.0.1:11434',
  lmstudio: 'http://127.0.0.1:1234'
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
  if (provider === 'custom' || isLocal(provider)) return true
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

const CHECK_TIME = 30_000

const checkSignal = (): AbortSignal => AbortSignal.timeout(CHECK_TIME)

const base64 = (data: Uint8Array): string => Buffer.from(data).toString('base64')

const dataUrl = ({ mediaType, data }: AiImage): string => `data:${mediaType};base64,${base64(data)}`

type Ask = {
  system: string
  messages: AiMessage[]
  images: AiImage[]
  maxTokens: number
  stream: boolean
  reasoning?: boolean
  effort?: Effort
}

// Thinking budgets for Gemini 2.5, which takes no level.
const BUDGET = { off: 0, low: 1024, medium: 8192, high: 24576 }

// How each provider is told how much to think. Nothing is sent for 'auto'.
function thinking(provider: ProviderId, model: string, reasoning?: boolean, effort?: Effort): object {
  const level = effort && effort !== 'auto' ? effort : undefined
  if (provider === 'anthropic') {
    if (!reasoning) return {}
    return {
      thinking: { type: 'adaptive', display: 'summarized' },
      ...(level && level !== 'off' && { output_config: { effort: level } })
    }
  }
  if (provider === 'google') {
    if (!reasoning) return {}
    const how = !level
      ? {}
      : /^gemini-2\.5/.test(model)
        ? { thinkingBudget: BUDGET[level] }
        : { thinkingLevel: (level === 'off' ? 'low' : level).toUpperCase() }
    return { includeThoughts: true, ...how }
  }
  if (!level) return {}
  const value = level === 'off' ? 'none' : level
  if (provider === 'openrouter') return { reasoning: { effort: value } }
  return { reasoning_effort: value }
}

// Ollama would otherwise keep only a few thousand words of a long document.
const contextFor = (characters: number): number =>
  Math.min(32768, Math.max(8192, Math.ceil(characters / 3) + 4096))


function request(target: Target, ask: Ask): { url: string; body: unknown } {
  const { provider, base, model } = target
  const { system, messages, images, maxTokens, stream, reasoning, effort } = ask
  const think = thinking(provider, model, reasoning, effort)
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
        ...think,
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
        generationConfig: { maxOutputTokens: maxTokens, ...(Object.keys(think).length && { thinkingConfig: think }) },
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
  if (provider === 'ollama') {
    const level = effort && effort !== 'auto' ? effort : undefined
    const length = system.length + messages.reduce((sum, m) => sum + m.text.length, 0)
    return {
      url: `${base}/api/chat`,
      body: {
        model,
        stream,
        ...(reasoning && level && { think: level === 'off' ? false : level }),
        options: { num_ctx: contextFor(length), num_predict: maxTokens },
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...messages.map(({ role, text }, i) => ({
            role,
            content: text,
            ...(withImages(i) && { images: images.map((image) => base64(image.data)) })
          }))
        ]
      }
    }
  }
  return {
    url: `${base}${provider === 'lmstudio' ? '/v1' : ''}/chat/completions`,
    body: {
      model,
      [provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
      ...(stream && { stream }),
      ...think,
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

export type Checked = { status: KeyStatus; error?: string }

// Is the key accepted, and then can it run the model? The second costs one token.
export async function check(fetch: Fetch, target: Target): Promise<Checked> {
  const { provider, base, key } = target
  const refused = async (answer: Response): Promise<Checked> => {
    const body = await answer.text()
    return { status: classify(provider, answer.status, body), error: failure(provider, answer.status, body, key).error }
  }
  try {
    // A server here is asked for its list only: loading a model can take minutes.
    if (isLocal(provider)) {
      const answer = await fetch(listUrl(target), init(target, checkSignal()))
      return answer.ok ? { status: 'Active' } : refused(answer)
    }
    // NVIDIA's model list answers without a key, so it shows nothing; OpenRouter's
    // too, but it has a page about the key itself.
    if (provider !== 'nvidia' && provider !== 'custom') {
      const url = provider === 'openrouter' ? `${base}/key` : `${base}/models`
      const answer = await fetch(url, init(target, checkSignal()))
      if (!answer.ok) return refused(answer)
    }
    // No model chosen yet: accepted is all that can be said.
    if (!target.model) return { status: 'Not verified' }
    const { url, body } = request(target, {
      system: '',
      messages: [{ role: 'user', text: 'Hi' }],
      images: [],
      maxTokens: 1,
      stream: false
    })
    const answer = await fetch(url, init(target, checkSignal(), body))
    if (answer.ok) return { status: 'Active' }
    const text = await answer.clone().text()
    // It ran, and one token was not enough for it to finish.
    if (answer.status === 400 && /max_tokens|max_completion_tokens|output limit/i.test(text)) return { status: 'Active' }
    return refused(answer)
  } catch (error) {
    const slow = (error as Error)?.name === 'TimeoutError'
    return {
      status: 'Could not reach provider',
      error: slow ? noAnswer(provider, CHECK_TIME / 1000) : unreachable(provider, error)
    }
  }
}

function listUrl({ provider, base }: Target): string {
  if (provider === 'ollama') return `${base}/api/tags`
  if (provider === 'lmstudio') return `${base}/api/v1/models`
  const query = provider === 'anthropic' ? '?limit=1000' : provider === 'google' ? '?pageSize=1000' : ''
  return `${base}/models${query}`
}

export async function models(fetch: Fetch, target: Target): Promise<{ models: ModelInfo[]; error?: string }> {
  const { provider, base, key } = target
  const signal = AbortSignal.timeout(isLocal(provider) ? 5000 : CHECK_TIME)
  try {
    let answer = await fetch(listUrl(target), init(target, signal))
    // Older LM Studio has only the OpenAI-style list.
    if (provider === 'lmstudio' && answer.status === 404) {
      answer = await fetch(`${base}/v1/models`, init(target, signal))
    }
    if (!answer.ok) return { models: [], error: failure(provider, answer.status, await answer.text(), key).error }
    return { models: readModels(provider, await answer.json()) }
  } catch (error) {
    return { models: [], error: unreachable(provider, error) }
  }
}

type Delta = { text: string; thinking: string }

const joined = (parts: { text?: string; thought?: boolean }[], thought: boolean): string =>
  parts.map((p) => (!!p.thought === thought ? (p.text ?? '') : '')).join('')

const word = (value: unknown): string => (typeof value === 'string' ? value : '')

// What a streamed event adds.
function delta(provider: ProviderId, event: any): Delta {
  if (event?.error || event?.type === 'error') throw new StreamError(JSON.stringify(event))
  if (provider === 'anthropic') {
    const change = event?.type === 'content_block_delta' ? event.delta : undefined
    return { text: word(change?.text), thinking: word(change?.thinking) }
  }
  if (provider === 'google') {
    const parts = event?.candidates?.[0]?.content?.parts ?? []
    return { text: joined(parts, false), thinking: joined(parts, true) }
  }
  if (provider === 'ollama') return { text: word(event?.message?.content), thinking: word(event?.message?.thinking) }
  const change = event?.choices?.[0]?.delta
  return { text: word(change?.content), thinking: word(change?.reasoning_content) || word(change?.reasoning) }
}

class StreamError extends Error {}

// Seconds with nothing arriving before the answer is given up on: to start, and
// after that. A model on this PC may first have to be loaded.
const waits = (provider: ProviderId): { first: number; next: number } =>
  isLocal(provider) ? { first: 300, next: 120 } : { first: 90, next: 120 }

const MAX_ANSWER = 1_000_000

// Streams an answer to `onText`. Stops, without failing, when `stop` aborts.
export async function stream(
  fetch: Fetch,
  target: Target,
  ask: Omit<Ask, 'stream' | 'maxTokens'>,
  stop: AbortSignal,
  onText: (text: string, thinking?: boolean) => void
): Promise<{ text: string; cancelled?: boolean } & Partial<Failure>> {
  const { provider, key } = target
  // Thinking is paid for out of the same allowance as the answer.
  const maxTokens = ask.reasoning ? 16384 : 4096
  const { url, body } = request(target, { ...ask, maxTokens, stream: true })
  const idle = new AbortController()
  const signal = AbortSignal.any([stop, idle.signal])
  let timer: ReturnType<typeof setTimeout> | undefined
  let seconds = waits(provider).first
  const wait = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => idle.abort(), seconds * 1000)
  }
  let text = ''
  let thought = 0
  try {
    wait()
    const answer = await fetch(url, init(target, signal, body))
    if (!answer.ok || !answer.body) return { text, ...failure(provider, answer.status, await answer.text(), key) }
    const reader = answer.body.getReader()
    const decoder = new TextDecoder()
    let held = ''
    const take = (line: string): void => {
      // Ollama sends one object a line; the others send server-sent events.
      if (provider !== 'ollama' && !line.startsWith('data:')) return
      const data = provider === 'ollama' ? line.trim() : line.slice(5).trim()
      if (!data || data === '[DONE]') return
      let event: unknown
      try {
        event = JSON.parse(data)
      } catch {
        return
      }
      const more = delta(provider, event)
      if (more.thinking && thought < MAX_ANSWER) {
        thought += more.thinking.length
        onText(more.thinking, true)
      }
      if (!more.text || text.length >= MAX_ANSWER) return
      text += more.text
      onText(more.text)
    }
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      seconds = waits(provider).next
      wait()
      held += decoder.decode(value, { stream: true })
      const lines = held.split('\n')
      held = lines.pop()!
      lines.forEach(take)
    }
    take(held + decoder.decode())
    if (text) return { text }
    return {
      text,
      error: thought ? 'The model only thought and gave no answer. Lower the reasoning setting and ask again.' : 'The model returned no text.'
    }
  } catch (error) {
    if (stop.aborted) return { text, cancelled: true }
    if (error instanceof StreamError) {
      const why = detail(error.message, key)
      return { text, error: `The provider stopped the answer${why ? `: ${why}` : ''}.` }
    }
    if (idle.signal.aborted) return { text, status: 'Could not reach provider', error: noAnswer(provider, seconds) }
    return { text, status: 'Could not reach provider', error: unreachable(provider, error) }
  } finally {
    clearTimeout(timer)
  }
}
