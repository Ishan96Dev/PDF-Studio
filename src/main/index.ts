import { app, BrowserWindow, Menu, nativeTheme, type TitleBarOverlay } from 'electron'
import { join } from 'node:path'

const TITLE_BAR_HEIGHT = 40

// The native caption buttons are drawn outside the page, so they cannot use CSS
// tokens. Keep these in step with --surface and --text in app/shell.css.
function titleBarOverlay(): TitleBarOverlay {
  const dark = nativeTheme.shouldUseDarkColors
  return {
    color: dark ? '#1c1c1f' : '#f7f7f8',
    symbolColor: dark ? '#f2f2f3' : '#1c1c1f',
    // One pixel short, so the title bar's bottom border runs under the buttons.
    height: TITLE_BAR_HEIGHT - 1
  }
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'PDF Studio',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(),
    backgroundColor: titleBarOverlay().color,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  window.once('ready-to-show', () => window.show())

  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const syncOverlay = (): void => window.setTitleBarOverlay(titleBarOverlay())
  nativeTheme.on('updated', syncOverlay)
  window.on('closed', () => nativeTheme.off('updated', syncOverlay))

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

void app.whenReady().then(() => {
  // No menu: the default one offers reload and developer tools in the installed app.
  if (app.isPackaged) Menu.setApplicationMenu(null)
  createWindow()
})

app.on('window-all-closed', () => app.quit())
