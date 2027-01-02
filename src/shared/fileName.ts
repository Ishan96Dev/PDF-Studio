// Used by both processes: the panel shows the very name the save dialog will suggest.

const LONGEST = 200
// How much of the end of a long name is always kept, beyond a longer ending.
const TAIL = 24
// Names Windows keeps for devices, with or without an ending.
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i

// Windows drops trailing dots and spaces itself, which would change the name.
const trim = (name: string): string => name.replace(/^\s+|(?<![\s.])[\s.]+$/g, '')

// A long name loses its middle, never its ending.
function shorten(name: string): string {
  if (name.length <= LONGEST) return name
  const dot = name.lastIndexOf('.')
  const ending = dot < 0 ? 0 : name.length - dot
  const tail = Math.min(LONGEST / 2, Math.max(TAIL, ending))
  // A cut through a pair leaves half a character, which goes too.
  return `${name.slice(0, LONGEST - 1 - tail)}…${name.slice(-tail)}`.replace(/\p{Cs}/gu, '')
}

// A file name out of a name a document suggests: no folders, nothing Windows
// refuses, expands or reads as a device, and nothing that disguises the ending.
export function safeFileName(name: string): string {
  const clean = name
    .slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
    // Halves of characters, controls, and what cannot be seen.
    .replace(/[\p{Cs}\p{Cc}\p{Cf}\p{Bidi_Control}\u034F\u115F\u1160\u3164\uFFA0]/gu, '')
    // A run of blanks would push the ending out of sight.
    .replace(/[\s\u2800]+/g, ' ')
    .replace(/[<>:"|?*%]/g, '_')
  const safe = trim(shorten(trim(clean)))
  if (!safe) return 'attachment'
  return RESERVED.test(safe) ? shorten(`_${safe}`) : safe
}
