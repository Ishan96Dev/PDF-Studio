import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { OpenedFile, OpenFailure, OpenResult, StudioApi } from '../shared/api'

// Rejects with the message the main process wrote, without Electron's prefix.
const invoke = <T>(channel: string, value?: unknown): Promise<T> =>
  ipcRenderer.invoke(channel, value).catch((error: Error) => {
    throw new Error(error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
  })

// Holds what arrives before the page is listening.
function inbox<T>() {
  const listeners = new Set<(items: T[]) => void>()
  let held: T[] = []
  const deliver = (items: T[]): void => {
    if (listeners.size === 0) held.push(...items)
    else if (items.length > 0) listeners.forEach((listener) => listener(items))
  }
  return {
    deliver,
    listening: (): boolean => listeners.size > 0,
    subscribe(listener: (items: T[]) => void): () => void {
      listeners.add(listener)
      deliver(held.splice(0))
      return () => void listeners.delete(listener)
    }
  }
}

const openedFiles = inbox<OpenedFile>()
const openFailures = inbox<OpenFailure>()

// Hands the failures to their listeners and returns the files.
function report({ files, errors }: OpenResult): OpenedFile[] {
  openFailures.deliver(errors)
  return files
}

// Files from "Open with": the main process queues them and the page takes them,
// so none are lost before the page is listening.
const takeQueued = (): void =>
  void invoke<OpenResult>('files:takeQueued').then((result) => openedFiles.deliver(report(result)))

ipcRenderer.on('files:queued', () => {
  if (openedFiles.listening()) takeQueued()
})

const studio: StudioApi = {
  getAppearance: () => ipcRenderer.invoke('appearance:get'),
  setAppearance: (a) => ipcRenderer.invoke('appearance:set', a),
  openDialog: () => invoke<OpenResult>('files:openDialog').then(report),
  openDropped: async (files) => {
    // The page's argument is never trusted to behave: no method of its own is
    // called, and getPathForFile throws for a forged File.
    if (!Array.isArray(files)) throw new Error('Invalid files')
    const paths = Array.prototype.map.call(files, (file: File) => webUtils.getPathForFile(file))
    // A File or Blob made by the page has no path.
    return report(await invoke<OpenResult>('files:openPaths', paths.filter(Boolean)))
  },
  openRecent: (path) => invoke('files:openRecent', path),
  listRecents: () => invoke('files:listRecents'),
  removeRecent: (path) => invoke('files:removeRecent', path),
  onOpenFiles: (cb) => {
    const unsubscribe = openedFiles.subscribe(cb)
    takeQueued()
    return unsubscribe
  },
  onOpenErrors: (cb) => openFailures.subscribe(cb),
  saveAs: (name, data) => invoke('files:saveAs', { name, data }),
  openLink: (url) => invoke('links:open', url),
  toggleFullScreen: () => invoke('window:toggleFullScreen'),
  copyImage: (png) => invoke('clipboard:writeImage', png),
  beginPrint: (pageCount) => invoke('print:begin', pageCount),
  printPage: (job, index, data, size) => invoke('print:page', { job, index, data, size }),
  finishPrint: (job) => invoke('print:finish', job),
  printResult: (job) => invoke('print:result', job),
  cancelPrint: () => invoke('print:cancel')
}

contextBridge.exposeInMainWorld('studio', studio)
