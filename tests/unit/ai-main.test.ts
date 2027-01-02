import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkUrl } from '../../src/main/features/ai-providers'
import { createAiService, type AiService } from '../../src/main/features/ai-service'

const BUILT_IN = 'nvapi-BUILT-IN-SECRET-000000000000'
const OWN = 'sk-own-SECRET-111111111111'

type Call = { url: string; headers: Record<string, string>; body: any; redirect?: string }
let calls: Call[]
let reply: (call: Call, signal: AbortSignal) => Response | Promise<Response>
let dir: string
let file: string
let ai: AiService
let canEncrypt: boolean

const json = (status: number, body: unknown = {}): Response => new Response(JSON.stringify(body), { status })
const sse = (...events: unknown[]): Response =>
  new Response(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''), { status: 200 })

function make(builtIn = BUILT_IN): AiService {
  return createAiService({
    file,
    builtInKey: () => builtIn,
    fetch: async (url, init) => {
      const call = {
        url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        redirect: init?.redirect
      }
      calls.push(call)
      return reply(call, init!.signal as AbortSignal)
    },
    secrets: {
      available: () => canEncrypt,
      encrypt: (text) => Buffer.from([...Buffer.from(text)].map((b) => b ^ 0x5a)),
      decrypt: (data) => Buffer.from([...data].map((b) => b ^ 0x5a)).toString()
    }
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ai-'))
  file = join(dir, 'ai.json')
  calls = []
  canEncrypt = true
  reply = () => json(200, {})
  ai = make()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const noSend = (): void => {}

describe('custom address', () => {
  it('allows https, and http only on this PC', () => {
    expect(checkUrl('https://example.com/v1/')).toBe('https://example.com/v1')
    expect(checkUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1')
    expect(checkUrl('http://127.0.0.1:1234/v1')).toBe('http://127.0.0.1:1234/v1')
    for (const bad of ['http://example.com/v1', 'ftp://x', 'nonsense', '', 'https://u:p@x.com', 'https://x.com/?a=1', 'http://localhost.evil.com', 5]) {
      expect(checkUrl(bad), String(bad)).toBeNull()
    }
  })
})

describe('settings', () => {
  it('starts on NVIDIA with the built-in key, which is never shown', async () => {
    const view = await ai.getSettings()
    expect(view.provider).toBe('nvidia')
    expect(view.mask).toBe(true)
    expect(view.providers.nvidia).toMatchObject({ model: 'qwen/qwen4-35b-a3b', key: 'built-in' })
    expect(view.providers.openai.key).toBe('none')
    expect(JSON.stringify(view)).not.toContain('SECRET')
  })

  it('has no key in a build without one', async () => {
    expect((await make('').getSettings()).providers.nvidia.key).toBe('none')
  })

  it('keeps a user key encrypted and masked, and goes back to the built-in one', async () => {
    const own = 'nvapi-MINE-SECRET-22222222abcd'
    const result = await ai.testKey({ provider: 'nvidia', key: own })
    expect(result).toMatchObject({ status: 'Active', saved: true })
    expect(result.settings.providers.nvidia).toMatchObject({ key: 'user', hint: '••••abcd', status: 'Active' })
    expect(JSON.stringify(result)).not.toContain('SECRET')
    expect(readFileSync(file, 'utf8')).not.toContain('SECRET')
    // A later run reads it back.
    calls = []
    await make().testKey({ provider: 'nvidia' })
    expect(calls[0].headers.authorization).toBe(`Bearer ${own}`)
    const removed = await ai.removeKey({ provider: 'nvidia' })
    expect(removed.providers.nvidia.key).toBe('built-in')
  })

  it('does not save a key Windows cannot encrypt', async () => {
    canEncrypt = false
    await expect(ai.testKey({ provider: 'openai', key: OWN, model: 'm' })).rejects.toThrow(/encrypt/)
    expect(calls).toEqual([])
  })

  it('rejects junk', async () => {
    await expect(ai.setSettings({ provider: 'evil' })).rejects.toThrow()
    await expect(ai.setSettings({ customUrl: 'http://example.com' })).rejects.toThrow()
    await expect(ai.testKey(null)).rejects.toThrow()
    await expect(ai.listModels({ provider: '__proto__' })).rejects.toThrow()
  })
})

describe('test and save', () => {
  it('fails the format check without calling anyone', async () => {
    for (const key of ['hello', 'sk-with space 123456', 'nvapi-zzzzzzzzzzzzzzzz']) {
      expect(await ai.testKey({ provider: 'openai', key, model: 'm' })).toMatchObject({ status: 'Invalid key', saved: false })
    }
    expect(calls).toEqual([])
  })

  it('asks NVIDIA only for one token, its model list needing no key', async () => {
    await ai.testKey({ provider: 'nvidia' })
    expect(calls.map((c) => c.url)).toEqual(['https://integrate.api.nvidia.com/v1/chat/completions'])
    expect(calls[0].body).toMatchObject({ model: 'qwen/qwen4-35b-a3b', max_tokens: 1 })
    expect(calls[0].redirect).toBe('error')
  })

  it('checks the key is accepted, then that it can run the model', async () => {
    await ai.testKey({ provider: 'openrouter', key: 'sk-or-SECRET-333333333333', model: 'x/y' })
    expect(calls.map((c) => c.url)).toEqual([
      'https://openrouter.ai/api/v1/key',
      'https://openrouter.ai/api/v1/chat/completions'
    ])
    calls = []
    await ai.testKey({ provider: 'anthropic', key: 'sk-ant-SECRET-4444444444', model: 'claude-x' })
    expect(calls.map((c) => c.url)).toEqual(['https://api.anthropic.com/v1/models', 'https://api.anthropic.com/v1/messages'])
    expect(calls[1].headers['x-api-key']).toBe('sk-ant-SECRET-4444444444')
    expect(calls[1].headers.authorization).toBeUndefined()
    calls = []
    await ai.testKey({ provider: 'google', key: 'AIzaSECRET55555555555555', model: 'gemini-x' })
    expect(calls[1].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent')
    expect(calls[1].headers['x-goog-api-key']).toBe('AIzaSECRET55555555555555')
    expect(calls[1].url).not.toContain('SECRET')
  })

  const cases: [number, unknown, string, boolean][] = [
    [401, {}, 'Invalid key', false],
    [402, {}, 'No credit or quota', true],
    [429, { error: { code: 'insufficient_quota' } }, 'No credit or quota', true],
    [429, { error: { message: 'slow down' } }, 'Rate limited', true],
    [404, {}, 'No access to this model', true],
    [403, { error: { message: 'Project does not have access to model' } }, 'No access to this model', true],
    [400, { error: { message: 'API key not valid' } }, 'Invalid key', false],
    [400, { error: { message: 'Your credit balance is too low' } }, 'No credit or quota', true],
    [400, { error: { message: 'max_tokens or model output limit was reached' } }, 'Active', true],
    [400, { error: { message: 'something odd' } }, 'Not verified', true],
    [500, {}, 'Could not reach provider', true]
  ]
  it.each(cases)('reads %i %j as %s', async (status, body, expected, saved) => {
    reply = (call) => (call.body ? json(status, body) : json(200))
    const result = await ai.testKey({ provider: 'openai', key: OWN, model: 'm' })
    expect(result).toMatchObject({ status: expected, saved })
    if (expected === 'Could not reach provider') expect(result.settings.providers.openai.status).toBe('Not verified')
  })

  it('reads a refused NVIDIA key', async () => {
    reply = () => json(403, { detail: 'Authorization failed' })
    expect(await ai.testKey({ provider: 'nvidia', key: 'nvapi-BAD-6666666666666666' })).toMatchObject({ status: 'Invalid key', saved: false })
  })

  it('saves a first key before any model is chosen, so that the list can be read', async () => {
    const result = await ai.testKey({ provider: 'openai', key: OWN })
    expect(result).toMatchObject({ status: 'Not verified', saved: true })
    expect(calls.map((c) => c.url)).toEqual(['https://api.openai.com/v1/models'])
  })

  it('saves as not verified when the network is down', async () => {
    reply = () => {
      throw new TypeError('fetch failed')
    }
    const result = await ai.testKey({ provider: 'openai', key: OWN, model: 'm' })
    expect(result).toMatchObject({ status: 'Could not reach provider', saved: true })
    expect(result.settings.providers.openai.status).toBe('Not verified')
  })
})

describe('a key stays with its host', () => {
  it('sends a custom key only to the address it was saved with', async () => {
    await ai.testKey({ provider: 'custom', url: 'https://one.example/v1', key: 'custom-SECRET-777777', model: 'm' })
    expect(calls.at(-1)!.headers.authorization).toBe('Bearer custom-SECRET-777777')
    calls = []
    const moved = await ai.setSettings({ customUrl: 'https://two.example/v1' })
    expect(moved.providers.custom.key).toBe('none')
    await ai.testKey({ provider: 'custom', model: 'm' })
    await ai.listModels({ provider: 'custom' })
    expect(JSON.stringify(calls)).not.toContain('SECRET')
  })

  it('never gives the built-in key to another provider', async () => {
    await ai.setSettings({ customUrl: 'http://localhost:1/v1' })
    await ai.testKey({ provider: 'custom', model: 'm' })
    await ai.listModels({ provider: 'custom' })
    await expect(ai.testKey({ provider: 'openai', model: 'm' })).rejects.toThrow(/key/)
    expect(JSON.stringify(calls)).not.toContain('SECRET')
  })
})

describe('model lists', () => {
  it('reads each shape', async () => {
    reply = () => json(200, { data: [{ id: 'b' }, { id: 'a' }] })
    expect((await ai.listModels({ provider: 'nvidia' })).models.map((m) => m.id)).toEqual(['a', 'b'])
    expect(calls[0].headers.authorization).toBeUndefined()
    await ai.testKey({ provider: 'google', key: 'AIzaSECRET55555555555555', model: 'g' })
    reply = () =>
      json(200, {
        models: [
          { name: 'models/gemini-a', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }
        ]
      })
    expect((await ai.listModels({ provider: 'google' })).models.map((m) => m.id)).toEqual(['gemini-a'])
  })

  it('says why there is none, without the key', async () => {
    reply = () => json(401, { error: 'SECRET' })
    const answer = await ai.listModels({ provider: 'nvidia' })
    expect(answer.error).toMatch(/did not accept the key/)
    expect(JSON.stringify(answer)).not.toContain('SECRET')
  })
})

const ask = { id: 'r1', provider: 'nvidia', model: 'qwen/qwen4-35b-a3b', system: 'sys', messages: [{ role: 'user', text: 'hi' }] }

describe('chat', () => {
  it('sends nothing before the notice is accepted', async () => {
    await expect(ai.chat(ask, noSend)).rejects.toThrow(/notice/)
    expect(calls).toEqual([])
  })

  it('streams an answer', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    reply = () => sse({ choices: [{ delta: { reasoning_content: 'hmm' } }] }, { choices: [{ delta: { content: 'Hel' } }] }, { choices: [{ delta: { content: 'lo' } }] }, '[DONE]')
    const send = vi.fn()
    expect(await ai.chat(ask, send)).toEqual({ text: 'Hello' })
    expect(send.mock.calls.map((c) => c[1])).toEqual([
      { id: 'r1', text: 'hmm', thinking: true },{ id: 'r1', text: 'Hel' }, { id: 'r1', text: 'lo' }])
    expect(calls[0].body).toMatchObject({
      stream: true,
      messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }]
    })
    expect(calls[0].headers.authorization).toBe(`Bearer ${BUILT_IN}`)
  })

  it('speaks Anthropic and Gemini, with page images', async () => {
    const image = { mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) }
    await ai.testKey({ provider: 'anthropic', key: 'sk-ant-SECRET-4444444444', model: 'c' })
    await ai.testKey({ provider: 'google', key: 'AIzaSECRET55555555555555', model: 'g' })
    await ai.setSettings({ accept: 'anthropic' })
    await ai.setSettings({ accept: 'google' })
    calls = []
    reply = () => sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'A' } })
    expect(await ai.chat({ ...ask, provider: 'anthropic', model: 'c', images: [image] }, noSend)).toEqual({ text: 'A' })
    expect(calls[0].body.system).toBe('sys')
    expect(calls[0].body.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } })
    reply = () => sse({ candidates: [{ content: { parts: [{ text: 'G' }] } }] })
    expect(await ai.chat({ ...ask, provider: 'google', model: 'g', images: [image] }, noSend)).toEqual({ text: 'G' })
    expect(calls[1].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/g:streamGenerateContent?alt=sse')
    expect(calls[1].body.contents[0].parts).toEqual([{ text: 'hi' }, { inlineData: { mimeType: 'image/png', data: 'AQID' } }])
  })

  it('reports a failure by status and remembers it', async () => {
    await ai.testKey({ provider: 'openai', key: OWN, model: 'm' })
    await ai.setSettings({ accept: 'openai' })
    reply = () => json(401, { error: { message: `bad key ${OWN}` } })
    const result = await ai.chat({ ...ask, provider: 'openai', model: 'm' }, noSend)
    expect(result).toMatchObject({ status: 'Invalid key' })
    expect(JSON.stringify(result)).not.toContain('SECRET')
    expect((await ai.getSettings()).providers.openai.status).toBe('Invalid key')
  })

  it('stops when cancelled, keeping what came', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    reply = (_call, signal) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"part"}}]}\n\n'))
            signal.addEventListener('abort', () => controller.error(signal.reason))
          }
        })
      )
    const result = await ai.chat(ask, () => void ai.cancel({ id: 'r1' }))
    expect(result).toEqual({ text: 'part', cancelled: true })
  })

  it('checks what the page sends', async () => {
    await ai.setSettings({ accept: 'nvidia' })
    for (const bad of [null, { ...ask, id: 1 }, { ...ask, messages: [] }, { ...ask, messages: [{ role: 'system', text: 'x' }] }, { ...ask, images: [{ mediaType: 'text/html', data: new Uint8Array(1) }] }]) {
      await expect(ai.chat(bad, noSend)).rejects.toThrow()
    }
    expect(calls).toEqual([])
  })
})
