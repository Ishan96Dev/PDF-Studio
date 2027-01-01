import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
  type IpcMainInvokeEvent,
  type OpenDialogOptions
} from 'electron'
import { join } from 'node:path'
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
  // The page may not ask for full screen itself: all web permissions are denied.
  handle('window:toggleFullScreen', (_value, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    window?.setFullScreen(!window.isFullScreen())
  })
}
