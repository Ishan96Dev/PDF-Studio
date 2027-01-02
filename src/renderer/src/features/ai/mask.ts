// Sensitive items are swapped for placeholders before anything is sent, and
// swapped back in what is shown. The list of which was which stays here.
export type Found = { start: number; end: number; kind: string }
export type Detect = (text: string) => Found[]

export type Masker = {
  mask(text: string): string
  restore(text: string): string
}

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function createMasker(detect: Detect): Masker {
  const placeholders = new Map<string, string>()
  const values = new Map<string, string>()
  const counts = new Map<string, number>()

  const placeholder = (value: string, kind: string): string => {
    let known = placeholders.get(value)
    if (known) return known
    const name = kind.toUpperCase().replace(/[^A-Z]+/g, ' ').trim() || 'ITEM'
    const next = (counts.get(name) ?? 0) + 1
    counts.set(name, next)
    known = `[${name} ${next}]`
    placeholders.set(value, known)
    values.set(known, value)
    return known
  }

  // What was found once is hidden wherever it turns up again, such as in an
  // answer that quotes it. Placeholders are matched first and left alone.
  const hideKnown = (text: string): string => {
    const known = [...placeholders.keys()].filter((value) => value.length >= 4).sort((a, b) => b.length - a.length)
    if (!known.length) return text
    const any = new RegExp(`\\[[A-Z ]+ \\d+\\]|${known.map(escape).join('|')}`, 'g')
    return text.replace(any, (found) => placeholders.get(found) ?? found)
  }

  return {
    mask(text) {
      const found = detect(text)
        .filter((f) => f.end > f.start)
        .sort((a, b) => a.start - b.start || b.end - a.end)
      let out = ''
      let done = 0
      for (let i = 0; i < found.length; ) {
        const { start, kind } = found[i]
        let end = found[i].end
        // Finds that overlap are hidden as one.
        for (i++; i < found.length && found[i].start < end; i++) end = Math.max(end, found[i].end)
        out += text.slice(done, start) + placeholder(text.slice(start, end), kind)
        done = end
      }
      return hideKnown(out + text.slice(done))
    },
    restore: (text) => text.replace(/\[[A-Z ]+ \d+\]/g, (found) => values.get(found) ?? found)
  }
}
