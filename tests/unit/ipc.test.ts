import { describe, expect, it, vi } from 'vitest'
import { registerIpc } from '../../src/main/ipc'

const { handlers, written, external, win, clip, decoded, saveDialog, writeFile } = vi.hoisted(() => {
  const win = { full: false, isFullScreen: () => win.full, setFullScreen: (on: boolean) => void (win.full = on) }
  return {
    handlers: new Map<string, (...args: unknown[]) => unknown>(),
    written: vi.fn(),
    external: vi.fn(),
    win,
    clip: vi.fn(),
    saveDialog: vi.fn(),
    writeFile: vi.fn(),
    decoded: { empty: false }
  }
})

vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  writeFile
}))

vi.mock('electron', () => ({
  app: { getPath: (name: string) => (name === 'downloads' ? 'C:\\Downloads' : '.') },
  dialog: { showSaveDialog: saveDialog },
  BrowserWindow: { fromWebContents: () => win },
  shell: { openExternal: external },
  clipboard: { write: clip },
  ClipboardItem: class {
    constructor(public items: Record<string, Blob>) {}
  },
  nativeImage: {
    createFromBuffer: () => ({ isEmpty: () => decoded.empty, toPNG: () => Buffer.from('encoded') })
  },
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

  // The start of a PNG: its signature and header, which give the size.
  const png = (width: number, height: number, bytes = 33): Uint8Array => {
    const out = Buffer.alloc(bytes)
    out.write('\x89PNG\r\n\x1a\n', 0, 'latin1')
    out.writeUInt32BE(13, 8)
    out.write('IHDR', 12, 'latin1')
    out.writeUInt32BE(width, 16)
    out.writeUInt32BE(height, 20)
    return new Uint8Array(out)
  }
  const copy = (value: unknown) => handlers.get('clipboard:writeImage')!(event, value)

  it('copies a picture, as encoded here', async () => {
    await copy(png(300, 100))
    expect(clip).toHaveBeenCalledTimes(1)
    const [[item]] = clip.mock.calls[0]
    expect(await item.items['image/png'].text()).toBe('encoded')
  })

  it('copies nothing that is not a picture of a sensible size', () => {
    clip.mockClear()
    const text = new TextEncoder().encode('not a picture, but long enough for a header')
    const bad: unknown[] = [
      undefined,
      'png',
      [1, 2, 3],
      png(1, 1).buffer,
      new Uint8Array(0),
      text,
      png(0, 10),
      png(20000, 1),
      png(8000, 8000),
      png(10, 10, 80 * 1024 * 1024 + 1)
    ]
    for (const value of bad) expect(() => copy(value)).toThrow('Invalid image')
    decoded.empty = true
    expect(() => copy(png(10, 10))).toThrow('Invalid image')
    decoded.empty = false
    expect(clip).not.toHaveBeenCalled()
  })

  const save = (value: unknown) => handlers.get('files:saveAs')!(event, value) as Promise<string | null>
  const data = new Uint8Array([1, 2, 3])

  it('saves only where the user chose, under a name made safe', async () => {
    saveDialog.mockResolvedValue({ canceled: false, filePath: 'D:\\chosen\\mine.bin' })
    await expect(save({ name: '..\\..\\CON.txt', data })).resolves.toBe('D:\\chosen\\mine.bin')
    expect(saveDialog.mock.calls[0][1]).toEqual({ defaultPath: 'C:\\Downloads\\_CON.txt' })
    expect(writeFile).toHaveBeenCalledExactlyOnceWith('D:\\chosen\\mine.bin', data)
    // Nothing is ever opened or run.
    expect(external).not.toHaveBeenCalled()
  })

  it('writes nothing when the user cancels', async () => {
    writeFile.mockClear()
    saveDialog.mockResolvedValue({ canceled: true, filePath: '' })
    await expect(save({ name: 'a.txt', data })).resolves.toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('says so, without paths or codes, when the file cannot be written', async () => {
    saveDialog.mockResolvedValue({ canceled: false, filePath: 'D:\\locked\\a.txt' })
    writeFile.mockRejectedValueOnce(new Error('EPERM: D:\\locked\\a.txt'))
    await expect(save({ name: 'a.txt', data })).rejects.toThrow(/^a\.txt couldn't be saved\.$/)
  })

  it('refuses anything that is not a name and some bytes', async () => {
    saveDialog.mockClear()
    const huge = new Uint8Array(0)
    Object.defineProperty(huge, 'byteLength', { value: 513 * 1024 * 1024 })
    for (const value of [
      undefined,
      null,
      'a.txt',
      { name: 7, data },
      { name: 'a.txt', data: 'text' },
      { name: 'a.txt', data: [1, 2] },
      { name: 'a'.repeat(40000), data },
      { name: 'a.txt', data: huge }
    ]) {
      await expect(async () => save(value)).rejects.toThrow('Invalid file')
    }
    expect(saveDialog).not.toHaveBeenCalled()
  })
})
