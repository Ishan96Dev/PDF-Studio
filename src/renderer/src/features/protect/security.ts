// Passwords, permissions and metadata. Worker side.
import { PDFDict, PDFDocument, PDFStream, type PDFRef, type SecurityOptions } from '@cantoo/pdf-lib'
import { openPdf, readSecurity } from '../../edit/pdf'
import type { Snapshot } from '../../edit/types'
import { collectGarbage, name } from './pdfpage'

export type Permissions = {
  printing: boolean
  copying: boolean
  modifying: boolean
  annotating: boolean
  fillingForms: boolean
  documentAssembly: boolean
}

export type PasswordOp = {
  // The document as it stands.
  source: Uint8Array
  openPassword: string
  ownerPassword: string
  permissions: Permissions
}

const secret = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('')

// Removes the old protection from a document opened with its password.
async function unprotected(source: Uint8Array, doc: PDFDocument): Promise<void> {
  const old = await readSecurity(source)
  if (old?.ref) doc.context.delete(old.ref as PDFRef)
  delete doc.context.trailerInfo.Encrypt
  // Old tables of the file, which still name the protection, go with it.
  collectGarbage(doc)
}

export async function setPassword(doc: PDFDocument, op: PasswordOp): Promise<Snapshot> {
  const { source, openPassword, ownerPassword, permissions } = op
  if (openPassword && openPassword === ownerPassword) {
    throw new Error('The two passwords must be different.')
  }
  const restricted = Object.values(permissions).some((allowed) => !allowed)
  if (!openPassword && !restricted && !ownerPassword) {
    throw new Error('Set a password, or turn off something that is allowed.')
  }
  await unprotected(source, doc)
  const allow: SecurityOptions['permissions'] = {
    ...permissions,
    printing: permissions.printing ? 'highResolution' : false,
    contentAccessibility: true
  }
  const owner = ownerPassword || secret()
  doc.encrypt({ userPassword: openPassword, ownerPassword: owner, permissions: allow })
  const bytes = await doc.save({ updateFieldAppearances: false })
  return { bytes, password: openPassword || undefined, owner }
}

// Only for someone who knows a password of the file.
export async function unlock(doc: PDFDocument, op: { source: Uint8Array; password: string }): Promise<Snapshot> {
  if (!(await readSecurity(op.source))) throw new Error('This file is not protected.')
  const wrong = new Error('That is not the password of this file.')
  if (!op.password) throw wrong
  await PDFDocument.load(op.source, { password: op.password, updateMetadata: false }).catch(() => {
    throw wrong
  })
  await unprotected(op.source, doc)
  return { bytes: await doc.save({ updateFieldAppearances: false }) }
}

export function removeMetadata(doc: PDFDocument): void {
  const { context } = doc
  delete context.trailerInfo.Info
  for (const [, object] of context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFDict ? object : object instanceof PDFStream ? object.dict : undefined
    if (!dict) continue
    for (const key of ['Metadata', 'PieceInfo', 'LastModified', 'Thumb']) dict.delete(name(key))
  }
  // Taken out of the file, with whatever earlier saves left behind.
  collectGarbage(doc)
}

export async function readInfo(args: { bytes: Uint8Array; password?: string }) {
  const doc = await openPdf(args.bytes, args.password)
  const entries: [string, string | undefined][] = [
    ['Title', doc.getTitle()],
    ['Author', doc.getAuthor()],
    ['Subject', doc.getSubject()],
    ['Keywords', doc.getKeywords()],
    ['Creator', doc.getCreator()],
    ['Producer', doc.getProducer()],
    ['Created', doc.getCreationDate()?.toLocaleString()],
    ['Modified', doc.getModificationDate()?.toLocaleString()]
  ]
  return {
    entries: entries.filter((e): e is [string, string] => !!e[1]),
    xmp: doc.catalog.has(name('Metadata')),
    protected: !!(await readSecurity(args.bytes))
  }
}
