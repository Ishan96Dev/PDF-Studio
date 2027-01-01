import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  type IpcMainInvokeEvent,
  type OpenDialogOptions
} from 'electron'
import { join } from 'node:path'
import { openPaths, openRecent, takeQueued } from './files'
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
    return result.canceled ? [] : open(result.filePaths)
  })
  // Only the preload script can call this, with paths the OS gave to real files.
  handle('files:openPaths', (value) => {
    if (!Array.isArray(value) || !value.every((path) => typeof path === 'string')) {
      throw new Error('Invalid paths')
    }
    return open(value)
  })
  handle('files:openRecent', (value) => openRecent(value, recentsFile(), Date.now()))
  handle('files:listRecents', () => readRecents(recentsFile()))
  // Nobody is waiting on these, so a file that has gone is only logged.
  handle('files:takeQueued', () =>
    open(takeQueued()).catch((error) => {
      console.error(error)
      return []
    })
  )
}
