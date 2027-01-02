// Which passwords of a protected file are known from the one that opened it.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFHexString, PDFString } from '@cantoo/pdf-lib'
// The package keeps these to itself; they are reached by their place in it.
import { CipherTransformFactory, PDF17, PDF20, encodeRevision6Password } from '../../../../node_modules/@cantoo/pdf-lib/es/core/crypto.js'

// `user` opens the file ('' if it opens by itself) and `owner` lifts its
// limits. Undefined where it cannot be known.
export type Passwords = { user?: string; owner?: string }

const name = PDFName.of

const latin = (bytes: Uint8Array): string => String.fromCharCode(...bytes)

// How a password shorter than 32 bytes is filled out.
const PADDING = [
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00,
  0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a
]

function unpadded(bytes: Uint8Array): string {
  for (let n = 0; n < 32; n++) if (bytes.subarray(n).every((b, i) => b === PADDING[i])) return latin(bytes.subarray(0, n))
  return latin(bytes)
}

// Null if the file is not protected.
export async function analyse(bytes: Uint8Array, password = ''): Promise<Passwords | null> {
  const peek = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  const entry = peek.context.trailerInfo.Encrypt
  const dict = entry && peek.context.lookup(entry)
  if (!(dict instanceof PDFDict)) return null
  const number = (key: string): number | undefined => {
    const value = dict.lookup(name(key))
    return value instanceof PDFNumber ? value.asNumber() : undefined
  }
  const string = (key: string): Uint8Array => (dict.lookup(name(key)) as PDFString | PDFHexString).asBytes()
  const id = (peek.context.lookup(peek.context.trailerInfo.ID, PDFArray).get(0) as PDFHexString).asBytes()
  const factory = new CipherTransformFactory(dict as never, id, password)
  const opensByItself = await PDFDocument.load(bytes, { password: '', updateMetadata: false }).then(
    () => true,
    () => false
  )
  const version = number('V')!
  const revision = number('R')!
  const o = string('O')
  const u = string('U')
  let isUser: boolean
  let isOwner = false
  let recovered: string | undefined
  if (version === 5) {
    const check = revision === 6 ? new PDF20() : new PDF17()
    const given = (revision === 6 ? encodeRevision6Password(password) : Uint8Array.from(password, (c) => c.charCodeAt(0))).subarray(0, 127)
    isUser = check.checkUserPassword(given, u.subarray(32, 40), u.subarray(0, 32))
    isOwner = !!password && check.checkOwnerPassword(given, o.subarray(32, 40), u.subarray(0, 48), o.subarray(0, 32))
  } else {
    const length = number('Length') || (version >= 4 ? 128 : 40)
    const given = Uint8Array.from(password, (c) => c.charCodeAt(0))
    const opens = (candidate: Uint8Array): boolean =>
      factory.prepareKeyData(id, candidate, o.subarray(0, 32), u.subarray(0, 32), number('P')!, revision, length, factory.encryptMetadata) !== null
    isUser = opens(given)
    if (password) {
      const behind = factory.decodeUserPassword(given, o.subarray(0, 32), revision, length)
      isOwner = opens(behind)
      if (isOwner) recovered = unpadded(behind)
    }
  }
  const user = opensByItself ? '' : isUser ? password : recovered
  return { user, owner: isOwner ? password : undefined }
}
