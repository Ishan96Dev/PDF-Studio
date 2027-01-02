// What the page may ask of the main process for the annotate area: the saved
// signatures, which are kept encrypted for the Windows user.
export type SignatureKind = 'signature' | 'initials'

export type NewSignature = { png: Uint8Array; kind: SignatureKind; name: string }

export type SavedSignature = NewSignature & { id: string }

export interface AnnotateApi {
  listSignatures(input?: undefined): Promise<SavedSignature[]>
  saveSignature(input: NewSignature): Promise<SavedSignature>
  removeSignature(id: string): Promise<void>
}

export const annotateMethods: Record<keyof AnnotateApi, true> = {
  listSignatures: true,
  saveSignature: true,
  removeSignature: true
}
