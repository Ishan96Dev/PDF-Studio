import { app, net, safeStorage } from 'electron'
import { join } from 'node:path'
import type { AiApi } from '../../shared/features/ai'
import { builtInNvidiaKey } from '../buildKey'
import { createAiService, type AiService } from './ai-service'
import type { Handlers } from './types'

let made: AiService | undefined

// Made on first use: the app's folders are known only once it is ready.
const service = (): AiService =>
  (made ??= createAiService({
    file: join(app.getPath('userData'), 'ai.json'),
    // Chromium's network stack, which follows the PC's proxy settings.
    fetch: (url, init) => net.fetch(url, init),
    secrets: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data)
    },
    builtInKey: builtInNvidiaKey
  }))

// Every argument is untrusted and is checked in ai-service.ts. The sender is
// checked before this runs.
export const ai: Handlers<AiApi> = {
  getSettings: () => service().getSettings(),
  setSettings: (value) => service().setSettings(value),
  testKey: (value) => service().testKey(value),
  removeKey: (value) => service().removeKey(value),
  listModels: (value) => service().listModels(value),
  chat: (value, { send }) => service().chat(value, send),
  cancel: (value) => service().cancel(value)
}
