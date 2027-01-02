// A document is untrusted, and so is what the page sends to the main process:
// only web and mail addresses ever leave the app.
const ALLOWED = ['http:', 'https:', 'mailto:']
const LONGEST = 4096
// What a mail link may fill in. A file to attach, and the like, is not among them.
const MAIL_FIELDS = ['to', 'subject', 'body', 'cc', 'bcc']

// Kept as written, not re-encoded, so that a space stays a space.
function trimMail(url: URL): void {
  const kept = url.search
    .slice(1)
    .split('&')
    .filter((field) => {
      try {
        return MAIL_FIELDS.includes(decodeURIComponent(field.split('=')[0]).toLowerCase())
      } catch {
        return false
      }
    })
  url.search = kept.join('&')
  url.hash = ''
}

// The address in its normal form, or null if it may not be opened.
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > LONGEST) return null
  try {
    const url = new URL(value)
    if (!ALLOWED.includes(url.protocol)) return null
    if (url.protocol === 'mailto:') trimMail(url)
    return url.href
  } catch {
    return null
  }
}
