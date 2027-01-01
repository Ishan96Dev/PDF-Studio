import { app, ipcMain, nativeTheme, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { isAppearance, readSettings, writeSettings } from './settings'

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

// Every channel goes through here: only the window's own top frame may call.
function handle(channel: string, listener: (value: unknown) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, value: unknown) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Untrusted sender')
    }
    return listener(value)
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
}
