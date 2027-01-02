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
import { join } from 'node:path'
import { MAX_PIXELS, MAX_SIDE } from '../shared/images'
import { safeLink } from '../shared/links'
import { openPaths, openRecent, removeRecent, takeQueued } from './files'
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
