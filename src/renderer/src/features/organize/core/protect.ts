// Setting and removing a document's password.
import type { PDFDocument } from '@cantoo/pdf-lib'
import { prune } from './pages'

export type Password = { newPassword: string; printing?: boolean; copying?: boolean; changing?: boolean }

const secret = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('')

// `doc` was opened with its password, so what is left is to save it plainly or
// encrypt it anew.
export async function setPassword(doc: PDFDocument, op: Password): Promise<{ bytes: Uint8Array; password: string; owner: string }> {
  const { newPassword, printing = true, copying = true, changing = true } = op
  if (typeof newPassword !== 'string' || !newPassword) throw new Error('Enter a password.')
  await doc.flush()
  // Drops the old protection's own entry.
  prune(doc)
  // The default cipher is AES-256.
  const owner = secret()
  doc.encrypt({
    userPassword: newPassword,
    ownerPassword: owner,
    permissions: {
      printing: printing ? 'highResolution' : false,
      copying,
      modifying: changing,
      annotating: changing,
      documentAssembly: changing,
      fillingForms: true,
      contentAccessibility: true
    }
  })
  return { bytes: await doc.save({ updateFieldAppearances: false }), password: newPassword, owner }
}

export async function removePassword(doc: PDFDocument): Promise<{ bytes: Uint8Array }> {
  await doc.flush()
  prune(doc)
  return { bytes: await doc.save({ updateFieldAppearances: false }) }
}
