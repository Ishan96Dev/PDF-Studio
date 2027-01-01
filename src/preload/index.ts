import { contextBridge } from 'electron'
import type { StudioApi } from '../shared/api'

const studio: StudioApi = {}

contextBridge.exposeInMainWorld('studio', studio)
