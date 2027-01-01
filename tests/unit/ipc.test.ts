import { describe, expect, it, vi } from 'vitest'
import { registerIpc } from '../../src/main/ipc'

const { handlers, written } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  written: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '.' },
  nativeTheme: { themeSource: 'system' },
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) }
}))

vi.mock('../../src/main/settings', async (original) => ({
  ...(await original<typeof import('../../src/main/settings')>()),
  writeSettings: written
}))

const value = { mode: 'dark', accent: 'teal', density: 'compact', background: 'dots' }
const mainFrame = {}
const sender = { mainFrame }

describe('ipc', () => {
  registerIpc()

  it('serves the main frame', () => {
    const event = { sender, senderFrame: mainFrame }
    expect(handlers.get('appearance:get')!(event)).toMatchObject({ accent: expect.any(String) })
    handlers.get('appearance:set')!(event, value)
    expect(written).toHaveBeenCalledTimes(1)
  })

  it.each([{}, null])('rejects every channel from another frame (%j)', (senderFrame) => {
    written.mockClear()
    for (const [channel, handler] of handlers) {
      expect(() => handler({ sender, senderFrame }, value), channel).toThrow('Untrusted sender')
    }
    expect(written).not.toHaveBeenCalled()
  })
})
