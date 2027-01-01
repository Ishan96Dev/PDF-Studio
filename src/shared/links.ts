// A document is untrusted, and so is what the page sends to the main process:
// only web and mail addresses ever leave the app.
const ALLOWED = ['http:', 'https:', 'mailto:']
const LONGEST = 4096

// The address in its normal form, or null if it may not be opened.
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > LONGEST) return null
  try {
    const url = new URL(value)
    return ALLOWED.includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}
