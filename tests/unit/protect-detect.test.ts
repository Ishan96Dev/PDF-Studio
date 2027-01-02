import { describe, expect, it } from 'vitest'
import { detectSensitive } from '../../src/renderer/src/features/protect/detect'

const found = (text: string) => detectSensitive(text).map((m) => [m.kind, text.slice(m.start, m.end)])

describe('detectSensitive', () => {
  it('finds emails and phone numbers', () => {
    expect(found('Write to rowan.vale+flat@example.co.uk or call +44 20 7946 0958.')).toEqual([
      ['email', 'rowan.vale+flat@example.co.uk'],
      ['phone', '+44 20 7946 0958']
    ])
    expect(found('Phone (555) 123-4567, mobile 98765 43210')).toEqual([
      ['phone', '(555) 123-4567'],
      ['phone', '98765 43210']
    ])
  })

  it('finds card numbers that pass the checksum, and IBANs', () => {
    expect(found('Card 4111 1111 1111 1111 on file')).toEqual([['card', '4111 1111 1111 1111']])
    expect(found('Serial 4111 1111 1111 1112')).not.toContainEqual(['card', '4111 1111 1111 1112'])
    expect(found('Pay GB82 WEST 1234 5698 7654 32 today')).toEqual([['account', 'GB82 WEST 1234 5698 7654 32']])
  })

  it('finds ID and account numbers', () => {
    expect(found('SSN 123-45-6789. PAN ABCDE1234F. Aadhaar 2345 6789 0123')).toEqual([
      ['id', '123-45-6789'],
      ['id', 'ABCDE1234F'],
      ['id', '2345 6789 0123']
    ])
    expect(found('Account number: 00123456789')).toEqual([['account', '00123456789']])
    expect(found('A/c No. 5566-7788-99; Passport No: K1234567')).toEqual([
      ['account', '5566-7788-99'],
      ['id', 'K1234567']
    ])
  })

  it('finds dates of birth only where they are said to be', () => {
    expect(found('Date of birth: 12/03/1988')).toEqual([['dob', '12/03/1988']])
    expect(found('DOB 4 March 1990, born on 1991-02-03')).toEqual([
      ['dob', '4 March 1990'],
      ['dob', '1991-02-03']
    ])
    expect(found('The term begins on 1 March 2027. Rent is 1,150 a month. Page 3 of 6.')).toEqual([])
  })

  it('returns sorted matches that do not overlap', () => {
    const matches = detectSensitive('a@b.io 4111111111111111 a@b.io')
    expect(matches.map((m) => m.start)).toEqual([...matches.map((m) => m.start)].sort((a, b) => a - b))
    matches.slice(1).forEach((m, i) => expect(m.start).toBeGreaterThanOrEqual(matches[i].end))
  })
})
