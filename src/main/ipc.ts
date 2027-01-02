import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  shell,
  type IpcMainInvokeEvent,
  type OpenDialogOptions
} from 'electron'
import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { MAX_PIXELS, MAX_SIDE } from '../shared/images'
import { MAX_SAVE_BYTES } from '../shared/limits'
import { safeLink } from '../shared/links'
import { openPaths, openRecent, removeRecent, safeFileName, takeQueued } from './files'
import { readRecents } from './recents'
import { isAppearance, readSettings, writeSettings } from './settings'

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')
const recentsFile = (): string => join(app.getPath('userData'), 'recents.json')

const OPEN_DIALOG: OpenDialogOptions = {
  properties: ['openFile', 'multiSelections'],
  filters: [{ name: 'PDF files', extensions: ['pdf'] }]
}

const open = (paths: string[]): ReturnType<typeof openPaths> => openPaths(paths, recentsFile(), Date.now())

// Room for the largest picture even if it hardly compresses.
const MAX_IMAGE_BYTES = 80 * 1024 * 1024
const PNG_START = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR', 'latin1')

// A PNG the view could have made. Its size is read from the header, so that a
// small file cannot ask for a huge picture to be decoded.
function pictureFrom(value: unknown): Buffer | null {
  if (!(value instanceof Uint8Array) || value.byteLength < 24 || value.byteLength > MAX_IMAGE_BYTES) return null
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (!bytes.subarray(0, PNG_START.length).equals(PNG_START)) return null
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  const fits = width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS
  return fits ? bytes : null
}

// Far longer than any real name; what is kept of it is much shorter.
const MAX_NAME = 32 * 1024

// What Windows notes on a download, so that it warns before running one.
const FROM_INTERNET = '[ZoneTransfer]\r\nZoneId=3\r\n'

// Written beside the target and then given its name, so that a failure leaves
// whatever was there whole. Marked first: it never exists there unmarked.
async function writeDownload(path: string, data: Uint8Array): Promise<void> {
  const temp = join(dirname(path), `~${randomUUID()}.tmp`)
  try {
    await writeFile(temp, data, { flag: 'wx' })
    if (process.platform === 'win32') {
      // A drive that is not NTFS has nowhere to keep the mark.
      await writeFile(`${temp}:Zone.Identifier`, FROM_INTERNET).catch(console.warn)
    }
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(console.error)
    throw error
  }
}

// Writes a file the document carries to where the user says, and nowhere else.
// It is never opened or run.
async function saveAs(value: unknown, window: BrowserWindow | null): Promise<string | null> {
  const { name, data } = (value ?? {}) as { name?: unknown; data?: unknown }
  if (typeof name !== 'string' || name.length > MAX_NAME) throw new Error('Invalid file')
  if (!(data instanceof Uint8Array) || data.byteLength > MAX_SAVE_BYTES) throw new Error('Invalid file')
  const options = { defaultPath: join(app.getPath('downloads'), safeFileName(name)) }
  // The dialog itself asks before a file is replaced.
  const result = await (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options))
  if (result.canceled || !result.filePath) return null
  try {
    await writeDownload(result.filePath, data)
  } catch (error) {
    console.error(error)
    throw new Error(`${basename(result.filePath)} couldn't be saved.`)
  }
  return result.filePath
}

// Every channel goes through here: only the window's own top frame may call.
function handle(channel: string, listener: (value: unknown, event: IpcMainInvokeEvent) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, value: unknown) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Untrusted sender')
    }
    return listener(value, event)
  })
}

// Call once, before the first window opens.
export function registerIpc(): void {
  // themeSource drives both prefers-color-scheme in the page and the title bar.
  nativeTheme.themeSource = readSettings(settingsFile()).mode

  handle('appearance:get', () => readSettings(settingsFile()))
  handle('appearance:set', (value) => {
    if (!isAppearance(value)) throw new Error('Invalid appearance')
    writeSettings(settingsFile(), value)
    nativeTheme.themeSource = value.mode
  })

  handle('files:openDialog', async (_value, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const result = await (window ? dialog.showOpenDialog(window, OPEN_DIALOG) : dialog.showOpenDialog(OPEN_DIALOG))
    return open(result.canceled ? [] : result.filePaths)
  })
  // The page cannot call this channel. The preload script sends only the paths
  // that webUtils gave for real File objects.
  handle('files:openPaths', (value) => {
    if (!Array.isArray(value) || !value.every((path) => typeof path === 'string')) {
      throw new Error('Invalid paths')
    }
    return open(value)
  })
  handle('files:openRecent', (value) => openRecent(value, recentsFile(), Date.now()))
  handle('files:listRecents', () => readRecents(recentsFile()))
  handle('files:removeRecent', (value) => removeRecent(value, recentsFile()))
  handle('files:takeQueued', () => open(takeQueued()))

  handle('files:saveAs', (value, event) => saveAs(value, BrowserWindow.fromWebContents(event.sender)))

  // The page has asked the user already; the address is still checked here.
  handle('links:open', (value) => {
    const url = safeLink(value)
    if (!url) throw new Error('Invalid link')
    return shell.openExternal(url)
  })
  // The page may not write pictures itself: all web permissions are denied. What
  // goes on the clipboard is encoded again here, never the page's own bytes.
  handle('clipboard:writeImage', (value) => {
    const bytes = pictureFrom(value)
    const image = bytes && nativeImage.createFromBuffer(bytes)
    if (!image || image.isEmpty()) throw new Error('Invalid image')
    const png = new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' })
    return clipboard.write([new ClipboardItem({ 'image/png': png })])
  })
  // The page may not ask for full screen itself: all web permissions are denied.
  handle('window:toggleFullScreen', (_value, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    window?.setFullScreen(!window.isFullScreen())
  })
}
