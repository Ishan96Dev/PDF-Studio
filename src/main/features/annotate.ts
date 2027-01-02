import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import type { AnnotateApi } from '../../shared/features/annotate'
import { createSignatureStore, type SignatureStore } from './signatureStore'
import type { Handlers } from './types'

// Made on first use: the profile folder is only settled once the app has started.
let store: SignatureStore | undefined
const signatures = (): SignatureStore =>
  (store ??= createSignatureStore(join(app.getPath('userData'), 'signatures.dat'), safeStorage))

// Every argument is untrusted: the store checks it. The sender is checked before this runs.
export const annotate: Handlers<AnnotateApi> = {
  listSignatures: () => signatures().list(),
  saveSignature: (value: unknown) => signatures().save(value),
  removeSignature: (value: unknown) => signatures().remove(value)
}
