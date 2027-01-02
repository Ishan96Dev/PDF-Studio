// Finds what is usually private in a run of text. Pure: used by Protect and by
// the AI area before text is sent anywhere. It can miss things.
export type SensitiveKind = 'email' | 'phone' | 'card' | 'account' | 'id' | 'dob'

type Found = { start: number; end: number; kind: string }

type Rule = {
  kind: SensitiveKind
  // With a group, only the group is the match; the rest is what gives it away.
  pattern: RegExp
  accept?: (value: string) => boolean
}

const digits = (value: string): string => value.replace(/\D/g, '')

function luhn(value: string): boolean {
  const number = digits(value)
  if (number.length < 13 || number.length > 19 || /^(\d)\1+$/.test(number)) return false
  let sum = 0
  for (let i = 0; i < number.length; i++) {
    let n = Number(number[number.length - 1 - i])
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2
    sum += n
  }
  return sum % 10 === 0
}

function iban(value: string): boolean {
  const plain = value.replace(/\s/g, '')
  if (plain.length < 15 || plain.length > 34) return false
  let rest = 0
  for (const char of plain.slice(4) + plain.slice(0, 4)) {
    const n = parseInt(char, 36)
    rest = (n > 9 ? rest * 100 + n : rest * 10 + n) % 97
  }
  return rest === 1
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const DATE = [
  '\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}',
  '\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}',
  `\\d{1,2}(?:st|nd|rd|th)?[ -]${MONTH}[ ,-]+\\d{2,4}`,
  `${MONTH} \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}`
].join('|')

// What follows a label such as "Account number:".
const LABELLED = '\\s*(?:number|no\\.?|num\\.?|#|id)?\\s*(?:is\\s+)?[:#=-]?\\s*'
const VALUE = '([A-Z0-9](?:[A-Z0-9/-]| (?=\\d)){3,28}[A-Z0-9])'

const hasDigits = (value: string): boolean => digits(value).length >= 4

// Earlier rules win where two would take the same characters.
const RULES: Rule[] = [
  { kind: 'email', pattern: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/giu },
  { kind: 'dob', pattern: new RegExp(`(?:date of birth|birth ?date|d\\.?o\\.?b\\.?|born(?: on)?)\\s*[:=-]?\\s*(${DATE})`, 'gi') },
  { kind: 'account', pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, accept: iban },
  { kind: 'card', pattern: /\b\d(?:[ -]?\d){12,18}\b/g, accept: luhn },
  {
    kind: 'account',
    pattern: new RegExp(`\\b(?:account|acct\\.?|a/c|iban|routing|sort code)${LABELLED}${VALUE}`, 'gi'),
    accept: hasDigits
  },
  {
    kind: 'id',
    pattern: new RegExp(
      `\\b(?:passport|licen[cs]e|national insurance|social security|tax ?id|employee id|customer id|member(?:ship)? id|policy|aadhaar|id card|identity card|(?<!\\w)id)${LABELLED}${VALUE}`,
      'gi'
    ),
    accept: hasDigits
  },
  // US social security, Indian PAN and Aadhaar, UK national insurance.
  { kind: 'id', pattern: /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g },
  { kind: 'id', pattern: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { kind: 'id', pattern: /(?<!\d[ -]?)\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b(?![ -]?\d)/g },
  { kind: 'id', pattern: /\b[A-CEGHJ-PR-TW-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/g },
  {
    kind: 'phone',
    pattern: /(?<![\w+])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,5}\)[ .-]?)?\d{2,5}(?:[ .-]?\d{2,5}){1,4}(?![\w])/g,
    accept: (value) => {
      const count = digits(value).length
      if (count < 8 || count > 15) return false
      // Dates, amounts and ranges are not telephone numbers.
      if (/^\d{4}[-. ]\d{1,2}[-. ]\d{1,2}$|^\d{1,2}[-.]\d{1,2}[-.]\d{2,4}$|^\d{4}\s?-\s?\d{4}$/.test(value)) return false
      if (value.startsWith('+') || value.includes('(')) return true
      // Bare digits need the shape of a number: 10 or more, or grouped.
      return count >= 10
    }
  }
]

export function detectSensitive(text: string): Found[] {
  const found: Found[] = []
  for (const { kind, pattern, accept } of RULES) {
    pattern.lastIndex = 0
    for (let match; (match = pattern.exec(text)); ) {
      const value = match[1] ?? match[0]
      const start = match.index + match[0].lastIndexOf(value)
      const end = start + value.length
      if (accept && !accept(value)) continue
      if (found.some((other) => start < other.end && end > other.start)) continue
      found.push({ start, end, kind })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}
