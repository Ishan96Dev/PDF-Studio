// Reading and writing documents, keeping their protection. Runs in the worker
// and in unit tests.
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, type SecurityOptions } from '@cantoo/pdf-lib'

type Security = { ref: PDFRef | null; permissions: number }

const text = new TextDecoder('latin1')

// How the file is protected, or null if it is not.
export async function readSecurity(bytes: Uint8Array): Promise<Security | null> {
  // A trailer that protects a file says so in plain letters.
  if (!text.decode(bytes).includes('/Encrypt')) return null
  const peek = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  const entry = peek.context.trailerInfo.Encrypt
  const dict = entry && peek.context.lookup(entry)
  if (!(dict instanceof PDFDict)) return null
  const permissions = dict.lookup(PDFName.of('P'))
  return {
    ref: entry instanceof PDFRef ? entry : null,
    permissions: permissions instanceof PDFNumber ? permissions.asNumber() : -4
  }
}

// Loads a document decrypted. Without a password, one that needs none.
export async function openPdf(bytes: Uint8Array, password?: string): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { password: password ?? '', updateMetadata: false })
}

// The permission bits of a file, as pdf-lib asks for them.
function permissionsOf(p: number): NonNullable<SecurityOptions['permissions']> {
  const has = (bit: number): boolean => (p & (1 << (bit - 1))) !== 0
  return {
    printing: has(3) ? (has(12) ? 'highResolution' : 'lowResolution') : false,
    modifying: has(4),
    copying: has(5),
    annotating: has(6),
    fillingForms: has(9),
    contentAccessibility: has(10),
    documentAssembly: has(11)
  }
}

export const randomSecret = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('')

// Saves a document as protected as `source` was: the password that opened it
// still does, and what was not permitted still is not. An owner password that is
// not known cannot be recovered, so a new unknown one takes its place.
export async function savePdf(
  doc: PDFDocument,
  security: Security | null,
  password?: string,
  owner?: string
): Promise<Uint8Array> {
  if (security) {
    const old = security.ref && doc.context.lookup(security.ref)
    // Only if it still is the old protection: its number may have been reused.
    if (old instanceof PDFDict && old.has(PDFName.of('O'))) doc.context.delete(security.ref!)
    doc.encrypt({
      userPassword: password ?? '',
      ownerPassword: owner || randomSecret(),
      permissions: permissionsOf(security.permissions)
    })
  }
  // Form appearances are left to whatever fills the form.
  return doc.save({ updateFieldAppearances: false })
}
