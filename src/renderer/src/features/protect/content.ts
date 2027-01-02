// Reads a page's drawing instructions far enough to find its text and pictures.
// No DOM. Content is handled as one character for each byte.

export type Op = { name: string; args: string[]; start: number; end: number }

const SPACE = /[\0\t\n\f\r ]/
const DELIMITER = /[\0\t\n\f\r ()<>[\]{}/%]/

// The end of the token starting at `i`.
function tokenEnd(s: string, i: number): number {
  const c = s[i]
  if (c === '(') {
    let depth = 0
    for (; i < s.length; i++) {
      if (s[i] === '\\') i++
      else if (s[i] === '(') depth++
      else if (s[i] === ')' && --depth === 0) return i + 1
    }
    return s.length
  }
  if (c === '[' || (c === '<' && s[i + 1] === '<')) {
    const close = c === '[' ? ']' : '>>'
    i += c === '[' ? 1 : 2
    while (i < s.length) {
      if (s.startsWith(close, i)) return i + close.length
      i = SPACE.test(s[i]) ? i + 1 : tokenEnd(s, i)
    }
    return s.length
  }
  if (c === '<') {
    const at = s.indexOf('>', i)
    return at < 0 ? s.length : at + 1
  }
  if (c === '%') {
    while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++
    return i
  }
  if (c === '/') i++
  else if (DELIMITER.test(c)) return i + 1
  while (i < s.length && !DELIMITER.test(s[i])) i++
  return i
}

export function parseContent(s: string): Op[] {
  const ops: Op[] = []
  let args: string[] = []
  let start = -1
  for (let i = 0; i < s.length; ) {
    if (SPACE.test(s[i])) {
      i++
      continue
    }
    let end = tokenEnd(s, i)
    const token = s.slice(i, end)
    if (token[0] === '%') {
      i = end
      continue
    }
    if (start < 0) start = i
    if (/^[A-Za-z'"]/.test(token) && !['true', 'false', 'null'].includes(token)) {
      // The bytes of a picture written into the page are not instructions.
      if (token === 'ID') {
        const done = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g
        done.lastIndex = end + 1
        const found = done.exec(s)
        end = found ? found.index + found[0].length : s.length
      }
      ops.push({ name: token, args, start, end })
      args = []
      start = -1
    } else args.push(token)
    i = end
  }
  return ops
}

// The bytes a string stands for.
export function stringBytes(token: string): string {
  if (token.startsWith('<')) {
    const hex = token.slice(1, -1).replace(/\s/g, '')
    let out = ''
    for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2).padEnd(2, '0'), 16))
    return out
  }
  const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }
  return token.slice(1, -1).replace(/\\([0-7]{1,3}|\r\n|[\s\S])/g, (_, e: string) =>
    /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8)) : /^[\r\n]/.test(e) ? '' : (escapes[e] ?? e)
  )
}

// The strings a show instruction draws.
export function shownStrings(op: Op): string[] {
  const last = op.args[op.args.length - 1] ?? ''
  const tokens = op.name === 'TJ' ? (last.match(/\((?:\\[\s\S]|[^\\()]|\([^()]*\))*\)|<[^<>]*>/g) ?? []) : [last]
  return tokens.filter((t) => /^[(<]/.test(t)).map(stringBytes)
}

export type Matrix = [number, number, number, number, number, number]

export const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5]
]

export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c
  if (!det) throw new Error('That cannot be moved.')
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export type Show = { op: number; x: number; y: number; size: number; fill: string }
export type Draw = { op: number; name: string; ctm: Matrix }

// Where each run of text starts and each named object is drawn, in page space.
export function walk(ops: Op[]): { shows: Show[]; draws: Draw[] } {
  const shows: Show[] = []
  const draws: Draw[] = []
  let state = { ctm: IDENTITY, fill: '0 g', size: 0, leading: 0, stretch: 1 }
  const saved: (typeof state)[] = []
  let line = IDENTITY
  let text = IDENTITY
  const move = (x: number, y: number): void => {
    line = text = multiply([1, 0, 0, 1, x, y], line)
  }
  const advance = (x: number): void => {
    text = multiply([1, 0, 0, 1, x, 0], text)
  }
  ops.forEach((op, index) => {
    const n = op.args.map(Number)
    switch (op.name) {
      case 'q':
        saved.push({ ...state })
        break
      case 'Q':
        state = saved.pop() ?? state
        break
      case 'cm':
        state.ctm = multiply(n as Matrix, state.ctm)
        break
      case 'g':
      case 'rg':
      case 'k':
        state.fill = `${op.args.join(' ')} ${op.name}`
        break
      case 'sc':
      case 'scn': {
        const kind = { 1: 'g', 3: 'rg', 4: 'k' }[op.args.length]
        if (kind && n.every(Number.isFinite)) state.fill = `${op.args.join(' ')} ${kind}`
        break
      }
      case 'BT':
        line = text = IDENTITY
        break
      case 'Tf':
        state.size = n[1]
        break
      case 'TL':
        state.leading = n[0]
        break
      case 'Tz':
        state.stretch = n[0] / 100
        break
      case 'Td':
        move(n[0], n[1])
        break
      case 'TD':
        state.leading = -n[1]
        move(n[0], n[1])
        break
      case 'Tm':
        line = text = n as Matrix
        break
      case 'T*':
        move(0, -state.leading)
        break
      case "'":
      case '"':
        move(0, -state.leading)
      // falls through
      case 'Tj':
      case 'TJ': {
        const m = multiply(text, state.ctm)
        shows.push({ op: index, x: m[4], y: m[5], size: Math.abs(state.size) * Math.hypot(m[2], m[3]), fill: state.fill })
        // Without the font's widths, half an em to a character is assumed.
        const characters = shownStrings(op).join('').length
        const kerning =
          op.name === 'TJ'
            ? (op.args[0].replace(/\((?:\\[\s\S]|[^\\()])*\)|<[^<>]*>/g, ' ').match(/-?[\d.]+/g) ?? []).reduce(
                (sum, k) => sum + Number(k),
                0
              )
            : 0
        advance((characters * 0.5 - kerning / 1000) * state.size * state.stretch)
        break
      }
      case 'Do':
        draws.push({ op: index, name: op.args[0]?.slice(1) ?? '', ctm: state.ctm })
        break
    }
  })
  return { shows, draws }
}

// Puts new text in place of some instructions.
export function splice(content: string, ops: Op[], changes: Map<number, string>): string {
  let out = ''
  let from = 0
  for (const [index, replacement] of [...changes].sort((a, b) => a[0] - b[0])) {
    out += content.slice(from, ops[index].start) + replacement
    from = ops[index].end
  }
  return out + content.slice(from)
}
