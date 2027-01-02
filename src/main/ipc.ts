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
import { MAX_CLIPBOARD_TEXT, MAX_SAVE_BYTES } from '../shared/limits'
import { safeLink } from '../shared/links'
import { setUnsaved } from './closeGuard'
import { chooseFolder, exportFile, save, saveDocumentAs, showInFolder, writeToFolder } from './documents'
import { areas } from './features'
import { kindOf, openPaths, openRecent, pickFilter, readPicked, removeRecent, safeFileName, takeQueued } from './files'
import { pictureFrom } from './picture'
import { isAppUrl } from './protocol'
import type { Handlers } from './features/types'
import { beginPrint, cancelPrint, finishPrint, printPage, printResult } from './print'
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

// The app's own pages; under `npm run dev`, the dev server's too.
function isOurPage(url: string): boolean {
  const devUrl = !app.isPackaged && process.env['ELECTRON_RENDERER_URL']
  return isAppUrl(url) || (!!devUrl && new URL(url).origin === new URL(devUrl).origin)
}

// Every channel goes through here: only the window's own top frame may call,
// and only while it shows a page of the app.
function handle(channel: string, listener: (value: unknown, event: IpcMainInvokeEvent) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, value: unknown) => {
    const frame = event.senderFrame
    if (!frame || frame !== event.sender.mainFrame || !isOurPage(frame.url)) {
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

  const windowOf = (event: IpcMainInvokeEvent): BrowserWindow | null => BrowserWindow.fromWebContents(event.sender)
  handle('files:save', (value) => save(value))
  handle('files:saveDocumentAs', (value, event) => saveDocumentAs(value, windowOf(event)))
  handle('files:export', (value, event) => exportFile(value, windowOf(event)))
  handle('files:chooseFolder', (_value, event) => chooseFolder(windowOf(event)))
  handle('files:writeToFolder', (value) => writeToFolder(value))
  handle('files:showInFolder', (value) => showInFolder(value))

  handle('files:pick', async (value, event) => {
    const { kind, multiple } = (value ?? {}) as { kind?: unknown; multiple?: unknown }
    const picked = kindOf(kind)
    const options: OpenDialogOptions = {
      properties: multiple === true ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [pickFilter(picked)]
    }
    const window = windowOf(event)
    const result = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
    return readPicked(result.canceled ? [] : result.filePaths, picked)
  })
  // As for files:openPaths, only the preload script can name these paths.
  handle('files:pickPaths', (value) => {
    const { paths, kind } = (value ?? {}) as { paths?: unknown; kind?: unknown }
    if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string')) {
      throw new Error('Invalid paths')
    }
    return readPicked(paths, kindOf(kind))
  })

  handle('clipboard:writeText', (value) => {
    if (typeof value !== 'string' || value.length > MAX_CLIPBOARD_TEXT) throw new Error('Invalid text')
    return clipboard.writeText(value)
  })

  handle('window:setUnsaved', (value, event) => {
    const window = windowOf(event)
    if (window) setUnsaved(window, value)
  })
  // The user has said what to do with their changes.
  handle('window:close', (_value, event) => windowOf(event)?.destroy())

  for (const [area, handlers] of Object.entries(areas)) {
    for (const [name, handler] of Object.entries(handlers as Handlers<Record<string, () => Promise<unknown>>>)) {
      handle(`${area}:${name}`, (value, event) =>
        handler(value, {
          window: windowOf(event),
          send: (what, payload) => {
            if (!event.sender.isDestroyed()) event.sender.send(`feature:${area}:${what}`, payload)
          }
        })
      )
    }
  }

  // The page has asked the user already; the address is still checked here.
  handle('links:open', (value) => {
    const url = safeLink(value)
    if (!url) throw new Error('Invalid link')
    return shell.openExternal(url)
  })
  // The page may not write pictures itself: all web permissions are denied. What
  // goes on the clipboard is encoded again here, never the page's own bytes.
  handle('clipboard:writeImage', (value) => {
    const bytes = pictureFrom(value, MAX_IMAGE_BYTES)
    const image = bytes && nativeImage.createFromBuffer(bytes)
    if (!image || image.isEmpty()) throw new Error('Invalid image')
    const png = new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' })
    return clipboard.write([new ClipboardItem({ 'image/png': png })])
  })
  // One page at a time; each message is checked there against the job and the
  // window that began it.
  const asking = (event: IpcMainInvokeEvent): BrowserWindow => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) throw new Error('Untrusted sender')
    return window
  }
  handle('print:begin', (value, event) => beginPrint(value, asking(event)))
  handle('print:page', (value, event) => printPage(value, asking(event)))
  handle('print:finish', (value, event) => finishPrint(value, asking(event)))
  handle('print:result', (value) => printResult(value))
  handle('print:cancel', () => cancelPrint())
  // The page may not ask for full screen itself: all web permissions are denied.
  handle('window:toggleFullScreen', (_value, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    window?.setFullScreen(!window.isFullScreen())
  })
}
