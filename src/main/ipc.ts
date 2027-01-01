import { app, ipcMain, nativeTheme } from 'electron'
import { join } from 'node:path'
import { isAppearance, readSettings, writeSettings } from './settings'

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

// Call once, before the first window opens.
export function registerIpc(): void {
  // themeSource drives both prefers-color-scheme in the page and the title bar.
  nativeTheme.themeSource = readSettings(settingsFile()).mode

  ipcMain.handle('appearance:get', () => readSettings(settingsFile()))
  ipcMain.handle('appearance:set', (_event, value: unknown) => {
    if (!isAppearance(value)) throw new Error('Invalid appearance')
    writeSettings(settingsFile(), value)
    nativeTheme.themeSource = value.mode
  })
}
