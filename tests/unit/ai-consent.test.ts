// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiSettingsView, ModelInfo } from '../../src/shared/features/ai'
import type { Session } from '../../src/renderer/src/doc/session'
import { staysHere, summarize } from '../../src/renderer/src/features/ai/run'
import { useAi } from '../../src/renderer/src/features/ai/store'

vi.mock('pdfjs-dist', () => ({}))

const settings = (model: string, provider = 'ollama') =>
  ({
    provider,
    mask: true,
    effort: 'auto',
    customUrl: '',
    accepted: ['ollama', 'lmstudio'],
    providers: { [provider]: { model, key: 'none' } }
  }) as unknown as AiSettingsView

let listed: ModelInfo[]
const chat = vi.fn(async (_request: any) => ({ text: 'ok' }))

beforeEach(() => {
  chat.mockClear()
  useAi.setState({ models: {}, chats: {} })
  ;(window as any).studio = {
    on: () => () => {},
    ai: {
      listModels: async () => ({ models: listed }),
      chat,
      getSettings: async () => useAi.getState().settings,
      setSettings: async () => useAi.getState().settings,
      cancel: async () => {}
    }
  }
})

const run = async (model: string) => {
  useAi.setState({ settings: settings(model) })
  const session = { id: 's', revision: 1, page: 1, doc: {} } as unknown as Session
  await summarize(session, { kind: 'selection', page: 1, text: 'Write to jo@example.com' }, 'short', false)
  return chat.mock.calls[0][0]
}

describe('what stays on this PC', () => {
  it('is only a model positively known to run on it', () => {
    useAi.setState({ models: {} })
    expect(staysHere(settings('a'))).toBe(false)
    useAi.setState({ models: { ollama: { loading: false, list: [{ id: 'a', price: 'local' }, { id: 'b', cloud: true }] } } })
    expect(staysHere(settings('a'))).toBe(true)
    expect(staysHere(settings('b'))).toBe(false)
    expect(staysHere(settings('c'))).toBe(false)
  })

  it('masks for a model listed as cloud, whatever its name, reading the list afresh', async () => {
    useAi.setState({ models: { ollama: { loading: false, list: [{ id: 'alias', price: 'local' }] } } })
    listed = [{ id: 'alias', cloud: true }]
    const request = await run('alias')
    expect(request.messages[0].text).not.toContain('jo@example.com')
    expect(request).toMatchObject({ model: 'alias', local: false })
  })

  it('sends as it is to a model on this PC, and says which it was made ready for', async () => {
    listed = [{ id: 'mine', price: 'local' }]
    const request = await run('mine')
    expect(request.messages[0].text).toContain('jo@example.com')
    expect(request).toMatchObject({ model: 'mine', local: true })
  })

  it('says what the text was made ready for, though the list changes before it is sent', async () => {
    listed = [{ id: 'mine', price: 'local' }]
    // Called as the request is put together, after the text is ready.
    ;(window as any).studio.on = () => {
      useAi.setState({ models: { ollama: { loading: false, list: [{ id: 'mine', cloud: true }] } } })
      return () => {}
    }
    const request = await run('mine')
    expect(request.messages[0].text).toContain('jo@example.com')
    // So the main process, which asks the server again, can refuse it.
    expect(request.local).toBe(true)
  })

  it('names the custom address the notice was about', async () => {
    const custom = { ...settings('m', 'custom'), accepted: ['custom'], customUrl: 'https://one.example/v1' }
    listed = [{ id: 'm' }]
    useAi.setState({ settings: custom as AiSettingsView })
    const session = { id: 's', revision: 1, page: 1, doc: {} } as unknown as Session
    await summarize(session, { kind: 'selection', page: 1, text: 'hi' }, 'short', false)
    expect(chat.mock.calls[0][0]).toMatchObject({ origin: 'https://one.example' })
  })
})
