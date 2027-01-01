import { describe, expect, it, vi } from 'vitest'
import { registerIpc } from '../../src/main/ipc'

const { handlers, written, external, win } = vi.hoisted(() => {
  const win = { full: false, isFullScreen: () => win.full, setFullScreen: (on: boolean) => void (win.full = on) }
  return {
    handlers: new Map<string, (...args: unknown[]) => unknown>(),
    written: vi.fn(),
    external: vi.fn(),
    win
  }
})

vi.mock('electron', () => ({
  app: { getPath: () => '.' },
  BrowserWindow: { fromWebContents: () => win },
  shell: { openExternal: external },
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

  const event = { sender, senderFrame: mainFrame }

  it('opens only web and mail links', () => {
    const open = (url: unknown) => handlers.get('links:open')!(event, url)
    open('https://example.com/')
    expect(external).toHaveBeenCalledExactlyOnceWith('https://example.com/')
    external.mockClear()
    for (const url of ['file:///C:/x.exe', 'javascript:alert(1)', 7, ['https://example.com/'], undefined]) {
      expect(() => open(url)).toThrow('Invalid link')
    }
    expect(external).not.toHaveBeenCalled()
  })

  it('toggles full screen', () => {
    handlers.get('window:toggleFullScreen')!(event)
    expect(win.full).toBe(true)
    handlers.get('window:toggleFullScreen')!(event)
    expect(win.full).toBe(false)
  })
})
