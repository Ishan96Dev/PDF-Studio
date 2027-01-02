import { app, BrowserWindow, dialog, Menu, nativeTheme, protocol, session, type TitleBarOverlay } from 'electron'
import { join, resolve } from 'node:path'
import tokensCss from '../renderer/src/theme/tokens.css?raw'
import { themeTokens } from '../shared/tokens'
import { hasUnsaved, setUnsaved } from './closeGuard'
import { pdfPathsFromArgv, queueFiles } from './files'
import { registerIpc } from './ipc'
import { clearPrintFiles, removePrintFilesSync } from './print'
import { APP_SCHEME, APP_URL, serve } from './protocol'

// Before the app is ready: its pages get an origin of their own, like a web page.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

// The native caption buttons are drawn outside the page, so they cannot use CSS
// variables. Their colours come from the same tokens file.
function titleBarOverlay(): TitleBarOverlay {
  const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  // The accent does not affect these colours.
  const tokens = themeTokens(tokensCss, theme, 'coral')
  return {
    color: tokens['--surface'],
    symbolColor: tokens['--text'],
    // One pixel short, so the title bar's bottom border runs under the buttons.
    height: parseInt(tokens['--title-bar-height'], 10) - 1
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
      nodeIntegration: false,
      // Lets the end to end tests drive edits. Never in the installed app.
      additionalArguments: app.isPackaged ? [] : ['--studio-testing']
    }
  })

  window.once('ready-to-show', () => window.show())

  window.on('close', (event) => {
    if (!hasUnsaved(window)) return
    event.preventDefault()
    window.webContents.send('window:close-request')
  })
  // A page that has crashed is started again, and says nothing of what it held.
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || window.isDestroyed()) return
    // Nothing is left to ask about.
    setUnsaved(window, false)
    const options = {
      type: 'error' as const,
      title: 'PDF Studio',
      message: 'PDF Studio ran into a problem and will reload.',
      detail: 'Open your files again. Changes that were not saved are lost.'
    }
    void dialog.showMessageBox(window, options).then(() => !window.isDestroyed() && window.reload())
  })

  // A reload navigates to the current URL and is allowed; anything else is not.
  window.webContents.on('will-navigate', (event) => {
    if (event.url !== window.webContents.getURL()) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const syncOverlay = (): void => window.setTitleBarOverlay(titleBarOverlay())
  nativeTheme.on('updated', syncOverlay)
  window.on('closed', () => nativeTheme.off('updated', syncOverlay))

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadURL(APP_URL)
  }
}

// "Open with" while the app is running: the new process hands over and quits.
function queueFromArgv(argv: string[], workingDirectory: string): void {
  queueFiles(pdfPathsFromArgv(argv).map((path) => resolve(workingDirectory, path)))
}

function start(): void {
  // The same id as the installer gives its shortcuts, so the taskbar groups them.
  app.setAppUserModelId('com.pdfstudio.app')

  queueFromArgv(process.argv, process.cwd())

  app.on('second-instance', (_event, argv, workingDirectory) => {
    queueFromArgv(argv, workingDirectory)
    // Before the window exists, the page takes the queue when it starts.
    // The hidden print window has a parent; the app's window has none.
    const window = BrowserWindow.getAllWindows().find((each) => !each.getParentWindow())
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
    window.webContents.send('files:queued')
  })

  void app.whenReady().then(() => {
    // No menu: the default one offers reload and developer tools in the installed app.
    if (app.isPackaged) Menu.setApplicationMenu(null)
    // The app needs no web permissions (camera, notifications, and so on).
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false)
    )
    session.defaultSession.setPermissionCheckHandler(() => false)
    protocol.handle(APP_SCHEME, (request) => serve(request, join(__dirname, '../renderer')))
    registerIpc()
    void clearPrintFiles()
    createWindow()
  })

  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', removePrintFilesSync)
}

if (app.requestSingleInstanceLock()) start()
else app.quit()
