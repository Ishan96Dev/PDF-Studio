import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { OpenedFile, StudioApi } from '../shared/api'

// Rejects with the message the main process wrote, without Electron's prefix.
const invoke = <T>(channel: string, value?: unknown): Promise<T> =>
  ipcRenderer.invoke(channel, value).catch((error: Error) => {
    throw new Error(error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
  })

// Files from "Open with": the main process queues them and the page takes them,
// so none are lost before the page is listening.
const listeners = new Set<(files: OpenedFile[]) => void>()
let undelivered: OpenedFile[] = []

function deliver(files: OpenedFile[]): void {
  if (listeners.size === 0) undelivered.push(...files)
  else if (files.length > 0) listeners.forEach((listener) => listener(files))
}

const takeQueued = (): void => void invoke<OpenedFile[]>('files:takeQueued').then(deliver)

ipcRenderer.on('files:queued', () => {
  if (listeners.size > 0) takeQueued()
})

const studio: StudioApi = {
  getAppearance: () => ipcRenderer.invoke('appearance:get'),
  setAppearance: (a) => ipcRenderer.invoke('appearance:set', a),
  openDialog: () => invoke('files:openDialog'),
  openDropped: async (files) => {
    // A file that did not come from the OS has no path.
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)
    return invoke('files:openPaths', paths)
  },
  openRecent: (path) => invoke('files:openRecent', path),
  listRecents: () => invoke('files:listRecents'),
  onOpenFiles: (cb) => {
    listeners.add(cb)
    deliver(undelivered.splice(0))
    takeQueued()
    return () => void listeners.delete(cb)
  }
}

contextBridge.exposeInMainWorld('studio', studio)
