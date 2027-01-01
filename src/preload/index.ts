import { contextBridge, ipcRenderer } from 'electron'
import type { StudioApi } from '../shared/api'

const studio: StudioApi = {
  getAppearance: () => ipcRenderer.invoke('appearance:get'),
  setAppearance: (a) => ipcRenderer.invoke('appearance:set', a)
}

contextBridge.exposeInMainWorld('studio', studio)
