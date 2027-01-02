import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerIpc } from '../../src/main/ipc'

const { handlers, written, external, win, clip, decoded, saveDialog, writeFile, rename, rm } = vi.hoisted(() => {
  const win = { full: false, isFullScreen: () => win.full, setFullScreen: (on: boolean) => void (win.full = on) }
  return {
    handlers: new Map<string, (...args: unknown[]) => unknown>(),
    written: vi.fn(),
    external: vi.fn(),
    win,
    clip: vi.fn(),
    saveDialog: vi.fn(),
    writeFile: vi.fn(),
    rename: vi.fn(),
    rm: vi.fn(),
    decoded: { empty: false }
  }
})

vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  writeFile,
  rename,
  rm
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
const mainFrame = { url: 'app://studio/index.html' }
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

  // Right frame, wrong page.
  it.each(['file:///C:/x/index.html', 'app://other/index.html', 'https://example.com/', 'about:blank'])(
    'rejects every channel from a main frame showing %s',
    (url) => {
      const frame = { url }
      for (const [channel, handler] of handlers) {
        expect(() => handler({ sender: { mainFrame: frame }, senderFrame: frame }, value), channel).toThrow('Untrusted sender')
      }
    }
  )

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
  const chosen = 'D:\\chosen\\mine.bin'
  const beside = /^D:\\chosen\\~[\w-]+\.tmp$/
  const zone = '[ZoneTransfer]\r\nZoneId=3\r\n'

  beforeEach(() => {
    for (const mock of [writeFile, rename, rm, saveDialog]) mock.mockReset().mockResolvedValue(undefined)
    saveDialog.mockResolvedValue({ canceled: false, filePath: chosen })
  })

  it('saves only where the user chose, under a name made safe', async () => {
    await expect(save({ name: '..\\..\\CON.txt', data })).resolves.toBe(chosen)
    expect(saveDialog.mock.calls[0][1]).toEqual({ defaultPath: 'C:\\Downloads\\_CON.txt' })
    // Written beside the chosen file first, so that a failure cannot cut it short.
    const [temp, written] = writeFile.mock.calls[0]
    expect(temp).toMatch(beside)
    expect(written).toBe(data)
    expect(rename).toHaveBeenCalledExactlyOnceWith(temp, chosen)
    // Nothing is ever opened or run.
    expect(external).not.toHaveBeenCalled()
  })

  it('marks the file as from the internet before it has its name', async () => {
    await save({ name: 'a.exe', data })
    const [temp] = writeFile.mock.calls[0]
    expect(writeFile.mock.calls[1].slice(0, 2)).toEqual([`${temp}:Zone.Identifier`, zone])
    expect(writeFile.mock.invocationCallOrder[1]).toBeLessThan(rename.mock.invocationCallOrder[0])
  })

  it('still saves where the drive cannot hold the mark', async () => {
    writeFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('EINVAL'))
    await expect(save({ name: 'a.exe', data })).resolves.toBe(chosen)
    expect(rename).toHaveBeenCalledTimes(1)
  })

  it('writes nothing when the user cancels', async () => {
    saveDialog.mockResolvedValue({ canceled: true, filePath: '' })
    await expect(save({ name: 'a.txt', data })).resolves.toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it.each(['the write', 'the rename'])('leaves the chosen file alone when %s fails', async (step) => {
    const failing = step === 'the write' ? writeFile : rename
    failing.mockRejectedValueOnce(new Error('EPERM: D:\\chosen\\mine.bin'))
    // Said without paths or codes.
    await expect(save({ name: 'a.txt', data })).rejects.toThrow(/^mine\.bin couldn't be saved\.$/)
    const [temp] = writeFile.mock.calls[0]
    expect(temp).toMatch(beside)
    expect(rm).toHaveBeenCalledExactlyOnceWith(temp, { force: true })
    expect(writeFile.mock.calls.some(([path]) => path === chosen)).toBe(false)
  })

  it('refuses anything that is not a name and some bytes', async () => {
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
