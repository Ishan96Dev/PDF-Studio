import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { OpenedFile, OpenFailure, OpenResult, StudioApi } from '../shared/api'
import { featureMethods, type FeatureApis } from '../shared/features'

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

// The paths behind real File objects. The page's argument is never trusted to
// behave: no method of its own is called, and getPathForFile throws for a forged
// File. A File or Blob made by the page has no path.
function pathsOf(files: unknown): string[] {
  if (!Array.isArray(files)) throw new Error('Invalid files')
  return Array.prototype.map.call(files, (file: File) => webUtils.getPathForFile(file)).filter(Boolean) as string[]
}

// Only the methods an area lists can be called.
const features = Object.fromEntries(
  Object.entries(featureMethods).map(([area, methods]) => [
    area,
    Object.fromEntries(
      Object.keys(methods).map((name) => [name, (value: unknown) => invoke(`${area}:${name}`, value)])
    )
  ])
) as unknown as FeatureApis

const closeRequests = new Set<() => void>()
ipcRenderer.on('window:close-request', () => closeRequests.forEach((listener) => listener()))

const studio: StudioApi = {
  ...features,
  getAppearance: () => ipcRenderer.invoke('appearance:get'),
  setAppearance: (a) => ipcRenderer.invoke('appearance:set', a),
  openDialog: () => invoke<OpenResult>('files:openDialog').then(report),
  openDropped: async (files) => report(await invoke<OpenResult>('files:openPaths', pathsOf(files))),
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
  cancelPrint: () => invoke('print:cancel'),
  save: (path, data) => invoke('files:save', { path, data }),
  saveDocumentAs: (name, data, beside) => invoke('files:saveDocumentAs', { name, data, beside }),
  exportFile: (name, data, beside) => invoke('files:export', { name, data, beside }),
  pickFiles: (kind, multiple) => invoke<OpenResult>('files:pick', { kind, multiple }).then(report),
  pickDropped: async (files, kind) =>
    report(await invoke<OpenResult>('files:pickPaths', { paths: pathsOf(files), kind })),
  chooseFolder: () => invoke('files:chooseFolder'),
  writeToFolder: (token, name, data) => invoke('files:writeToFolder', { token, name, data }),
  showInFolder: (path) => invoke('files:showInFolder', path),
  copyText: (text) => invoke('clipboard:writeText', text),
  setUnsaved: (unsaved) => invoke('window:setUnsaved', unsaved),
  onCloseRequest: (cb) => {
    const listener = (): void => cb()
    closeRequests.add(listener)
    return () => void closeRequests.delete(listener)
  },
  closeWindow: () => invoke('window:close'),
  on: (area, event, cb) => {
    if (!Object.hasOwn(featureMethods, area) || !/^[\w-]+$/.test(event)) throw new Error('Invalid event')
    const channel = `feature:${area}:${event}`
    const listener = (_event: unknown, payload: unknown): void => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => void ipcRenderer.removeListener(channel, listener)
  },
  testing: process.argv.includes('--studio-testing')
}

contextBridge.exposeInMainWorld('studio', studio)
