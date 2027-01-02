import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAiService, type AiService } from '../../src/main/features/ai-service'

const KEY = 'nvapi-BUILT-IN-SECRET-000000000000'

type Call = { url: string; headers: Record<string, string>; body: any }
let calls: Call[]
let reply: (call: Call, signal: AbortSignal) => Response | Promise<Response>
let dir: string
let ai: AiService

const json = (status: number, body: unknown = {}): Response => new Response(JSON.stringify(body), { status })
const sse = (...events: unknown[]): Response =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200 })
const lines = (...events: unknown[]): Response =>
  new Response(events.map((e) => JSON.stringify(e)).join('\n'), { status: 200 })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ai-m-'))
  calls = []
  reply = () => json(200, {})
  ai = createAiService({
    file: join(dir, 'ai.json'),
    builtInKey: () => KEY,
    fetch: async (url, init) => {
      const call = {
        url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: init?.body ? JSON.parse(String(init.body)) : undefined
      }
      calls.push(call)
      return reply(call, init!.signal as AbortSignal)
    },
    secrets: { available: () => true, encrypt: (t) => Buffer.from(t), decrypt: (d) => d.toString() }
  })
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.useRealTimers()
})

const ask = { id: 'r1', provider: 'nvidia', model: 'qwen/qwen4-35b-a3b', system: 'sys', messages: [{ role: 'user', text: 'hi' }] }
const byId = async (provider: string) =>
  Object.fromEntries((await ai.listModels({ provider })).models.map((m) => [m.id, m]))

describe('model tags', () => {
  it('marks NVIDIA free endpoints, leaves others untagged and drops what cannot chat', async () => {
    reply = () =>
      json(200, {
        data: [{ id: 'qwen/qwen4-35b-a3b' }, { id: 'google/gemma-3-4b-it' }, { id: 'nvidia/nvclip' }, { id: 'moonshotai/kimi-k3.1-pro' }]
      })
    const list = await byId('nvidia')
    expect(list['qwen/qwen4-35b-a3b']).toMatchObject({ price: 'free-endpoint', reasoning: true, vision: true, ocr: true })
    expect(list['google/gemma-3-4b-it'].price).toBeUndefined()
    expect(list['moonshotai/kimi-k3.1-pro']).toMatchObject({ price: 'free-endpoint', busy: true })
    expect(list['nvidia/nvclip']).toBeUndefined()
  })

  it('reads OpenRouter prices and abilities, claiming nothing it is not told', async () => {
    reply = () =>
      json(200, {
        data: [
          {
            id: 'a/free',
            pricing: { prompt: '0', completion: '0' },
            architecture: { input_modalities: ['text', 'image'] },
            supported_parameters: ['reasoning']
          },
          { id: 'b/paid', pricing: { prompt: '0.000001', completion: '0' } },
          { id: 'c/unknown' }
        ]
      })
    const list = await byId('openrouter')
    expect(list['a/free']).toMatchObject({ price: 'free-endpoint', vision: true, reasoning: true })
    expect(list['b/paid']).toMatchObject({ price: 'paid' })
    expect(list['c/unknown']).toEqual({ id: 'c/unknown' })
  })

  it('reads Gemini models, with the free tier as published and the key in a header', async () => {
    await ai.testKey({ provider: 'google', key: 'AIzaSECRET55555555555555' })
    calls = []
    reply = () =>
      json(200, {
        models: [
          { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], thinking: true },
          { name: 'models/gemini-3.1-pro-preview', supportedGenerationMethods: ['generateContent'], thinking: true },
          { name: 'models/gemini-3.8-flash-tts', supportedGenerationMethods: ['generateContent'] }
        ]
      })
    const list = await byId('google')
    expect(list['gemini-3.8-flash']).toMatchObject({ price: 'free-tier', reasoning: true, vision: true })
    expect(list['gemini-3.1-pro-preview'].price).toBe('paid')
    expect(list['gemini-3.8-flash-tts']).toBeUndefined()
    expect(calls[0].url).not.toContain('SECRET')
    expect(calls[0].headers['x-goog-api-key']).toContain('SECRET')
  })

  it('finds Ollama models on this PC, telling cloud ones apart', async () => {
    reply = () =>
      json(200, {
        models: [
          { name: 'qwen3.5:latest', capabilities: ['completion', 'vision', 'thinking'] },
          { name: 'embed:latest', capabilities: ['embedding'] },
          { name: 'kimi:cloud', capabilities: ['completion'] }
        ]
      })
    const list = await byId('ollama')
    expect(calls[0].url).toBe('http://127.0.0.1:11434/api/tags')
    expect(calls[0].headers.authorization).toBeUndefined()
    expect(list['qwen3.5:latest']).toMatchObject({ price: 'local', vision: true, reasoning: true })
    expect(list['kimi:cloud']).toMatchObject({ cloud: true })
    expect(list['kimi:cloud'].price).toBeUndefined()
    expect(list['embed:latest']).toBeUndefined()
  })

  it('finds LM Studio models, and says when it is not running or wants a token', async () => {
    reply = () =>
      json(200, {
        models: [
          { key: 'q', type: 'llm', capabilities: { vision: true, reasoning: { allowed_options: ['off', 'on'] } } },
          { key: 'e', type: 'embedding' }
        ]
      })
    const q = (await byId('lmstudio'))['q']
    expect(q).toMatchObject({ vision: true, reasoning: true })
    // LM Link lists models on other machines the same way, so none is claimed.
    expect(q.price).toBeUndefined()
    expect(calls[0].url).toBe('http://127.0.0.1:1234/api/v1/models')
    reply = () => {
      throw new TypeError('net::ERR_CONNECTION_REFUSED')
    }
    expect((await ai.listModels({ provider: 'lmstudio' })).error).toMatch(/LM Studio is not running/)
    reply = () => json(401, {})
    expect((await ai.listModels({ provider: 'lmstudio' })).error).toMatch(/token/)
  })
})

describe('thinking', () => {
  it('streams it apart from the answer and asks for the chosen effort', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    reply = () => sse({ choices: [{ delta: { reasoning_content: 'hmm' } }] }, { choices: [{ delta: { content: 'Yes' } }] })
    const send = vi.fn()
    const result = await ai.chat({ ...ask, reasoning: true, effort: 'off' }, send)
    expect(result).toEqual({ text: 'Yes' })
    expect(send.mock.calls.map((c) => c[1])).toEqual([
      { id: 'r1', text: 'hmm', thinking: true },
      { id: 'r1', text: 'Yes' }
    ])
    expect(calls[0].body).toMatchObject({ reasoning_effort: 'none', max_tokens: 16384 })
  })

  it('speaks Ollama, on loopback, with no notice for a model on this PC', async () => {
    await ai.setSettings({ model: { provider: 'ollama', model: 'qwen3.5:latest' } })
    reply = (call) =>
      call.url.endsWith('/api/tags')
        ? json(200, { models: [{ name: 'qwen3.5:latest', capabilities: ['completion', 'thinking', 'vision'] }] })
        : lines({ message: { thinking: 't' } }, { message: { content: 'A' } }, { done: true })
    const image = { mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) }
    const result = await ai.chat({ ...ask, provider: 'ollama', model: 'qwen3.5:latest', reasoning: true, effort: 'low', images: [image] }, vi.fn())
    expect(result).toEqual({ text: 'A' })
    const call = calls.at(-1)!
    expect(call.url).toBe('http://127.0.0.1:11434/api/chat')
    expect(call.body).toMatchObject({ stream: true, think: 'low' })
    expect(call.body.messages[1].images).toEqual(['AQID'])
    expect(call.body.options.num_ctx).toBeGreaterThanOrEqual(8192)
  })

  it('still asks for the notice before an Ollama cloud model', async () => {
    await ai.setSettings({ model: { provider: 'ollama', model: 'kimi:cloud' } })
    await expect(ai.chat({ ...ask, provider: 'ollama', model: 'kimi:cloud' }, vi.fn())).rejects.toThrow(/notice/)
    expect(calls.filter((c) => c.body)).toEqual([])
  })
})

describe('consent', () => {
  const tags = (...models: object[]) => {
    reply = (call) =>
      call.url.endsWith('/api/tags') ? json(200, { models }) : lines({ message: { content: 'A' } }, { done: true })
  }
  const chat = async (model: string, more: object = {}) => {
    await ai.setSettings({ model: { provider: 'ollama', model } })
    return ai.chat({ ...ask, provider: 'ollama', model, ...more }, vi.fn())
  }
  const sent = () => calls.filter((c) => c.body)

  it('asks before a model Ollama runs elsewhere, whatever it is called', async () => {
    tags({ name: 'alias:latest', remote_host: 'https://ollama.com:443' }, { name: 'other:latest', remote_model: 'x' })
    await expect(chat('alias:latest')).rejects.toThrow(/notice/)
    await expect(chat('other:latest')).rejects.toThrow(/notice/)
    expect(sent()).toEqual([])
  })

  it('asks when nothing is known of the model, or the list cannot be read', async () => {
    tags({ name: 'another:latest' })
    await expect(chat('mine:latest')).rejects.toThrow(/notice/)
    reply = () => {
      throw new TypeError('net::ERR_CONNECTION_REFUSED')
    }
    await expect(chat('mine:latest')).rejects.toThrow(/not running|notice/)
    expect(sent()).toEqual([])
  })

  it('refuses text made ready for this PC once the model is no longer on it', async () => {
    await ai.setSettings({ accept: 'ollama' })
    tags({ name: 'alias:latest', remote_host: 'https://ollama.com:443' })
    await expect(chat('alias:latest', { local: true })).rejects.toThrow(/no longer/)
    expect(sent()).toEqual([])
  })

  it('refuses a request made for another model', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    await ai.setSettings({ model: { provider: 'nvidia', model: 'other/model' } })
    await expect(ai.chat(ask, vi.fn())).rejects.toThrow(/model was changed/)
    await expect(ai.chat({ ...ask, model: undefined }, vi.fn())).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('never counts a custom localhost address as this PC', async () => {
    await ai.setSettings({ customUrl: 'http://localhost:11434/v1', model: { provider: 'custom', model: 'm' } })
    await expect(ai.chat({ ...ask, provider: 'custom', model: 'm', origin: 'http://localhost:11434' }, vi.fn())).rejects.toThrow(/notice/)
    // A custom address never moves a local provider.
    tags({ name: 'm:latest' })
    await chat('m:latest', { local: true })
    expect(calls.every((c) => c.url.startsWith('http://127.0.0.1:11434/'))).toBe(true)
  })

  it('asks before any LM Studio model, as its list cannot say where one runs', async () => {
    await ai.setSettings({ model: { provider: 'lmstudio', model: 'q' } })
    reply = (call) =>
      call.url.endsWith('/api/v1/models') ? json(404) : json(200, { data: [{ id: 'q', object: 'model' }] })
    expect((await byId('lmstudio'))['q'].price).toBeUndefined()
    await expect(ai.chat({ ...ask, provider: 'lmstudio', model: 'q' }, vi.fn())).rejects.toThrow(/notice/)
    expect(sent()).toEqual([])
  })

  it('sends nothing once cancelled, even while the model list is still being read', async () => {
    await ai.setSettings({ model: { provider: 'ollama', model: 'mine' } })
    let list!: () => void
    reply = () => new Promise((done) => (list = () => done(json(200, { models: [{ name: 'mine' }] }))))
    const answer = ai.chat({ ...ask, provider: 'ollama', model: 'mine' }, vi.fn())
    await ai.cancel({ id: 'r1' })
    list()
    expect(await answer).toEqual({ text: '', cancelled: true })
    expect(sent()).toEqual([])
  })

  it('refuses text for a custom address that has since changed', async () => {
    for (const customUrl of ['https://two.example/v1', 'https://one.example/v1']) {
      await ai.setSettings({ customUrl, model: { provider: 'custom', model: 'm' } })
      await ai.setSettings({ accept: 'custom' })
    }
    const request = { ...ask, provider: 'custom', model: 'm' }
    await expect(ai.chat({ ...request, origin: 'https://two.example' }, vi.fn())).rejects.toThrow(/address was changed/)
    await expect(ai.chat(request, vi.fn())).rejects.toThrow(/address was changed/)
    expect(calls).toEqual([])
  })
})

describe('errors give the real reason', () => {
  const failed = async (status: number, body: unknown) => {
    await ai.setSettings({ accept: 'nvidia' })
    reply = () => json(status, body)
    return (await ai.chat(ask, vi.fn())).error!
  }

  it('says what a provider fault was, without keys', async () => {
    const said = await failed(503, { error: { message: `content safety screening is temporarily unavailable ${KEY}` } })
    expect(said).toMatch(/NVIDIA.*503.*content safety screening/)
    expect(said).not.toContain('SECRET')
  })

  it('tells a missing model and one out of service', async () => {
    expect(await failed(404, { detail: "Function 'x': Not found for account 'abc'" })).toMatch(/does not offer this model.*404/)
    expect(await failed(400, { detail: "Function id 'x': DEGRADED function cannot be invoked" })).toMatch(/out of service/)
  })

  it('names the network error', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    reply = () => {
      throw new TypeError('net::ERR_NAME_NOT_RESOLVED')
    }
    expect((await ai.chat(ask, vi.fn())).error).toMatch(/Could not connect to NVIDIA.*ERR_NAME_NOT_RESOLVED/)
  })

  it('says a silent model did not answer in time', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    vi.useFakeTimers()
    reply = (_c, signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    const answer = ai.chat(ask, vi.fn())
    await vi.advanceTimersByTimeAsync(91_000)
    expect((await answer).error).toMatch(/did not answer within 90 seconds/)
  })
})
