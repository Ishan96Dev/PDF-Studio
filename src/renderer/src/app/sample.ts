// A made-up lease packet to try the tools on. Every name, address and number in
// it is invented. Built on the spot, so nothing extra ships.
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from '@cantoo/pdf-lib'

const ink = rgb(0.13, 0.13, 0.12)
const muted = rgb(0.42, 0.41, 0.38)
const accent = rgb(0.76, 0.25, 0.18)
const rule = rgb(0.8, 0.78, 0.74)

type Section = [heading: string, lines: string[]]

const PAGES: [title: string, sections: Section[]][] = [
  [
    'Tenancy agreement',
    [
      [
        '1. The parties',
        [
          'This agreement is between Alder Row Homes (the landlord) and Sam Okafor',
          '(the tenant) for Flat 3, 27 Quarry Street, Westbrook.',
          'Tenant email: sam.okafor@example.com',
          'Tenant phone: +44 7700 900123',
          'Date of birth: 14 March 1994'
        ]
      ],
      [
        '2. Term and rent',
        [
          'The tenancy runs for twelve months from 1 April 2027.',
          'The rent is 975 a month, due on the first day of each month.',
          'A deposit of 1,125 is paid before the keys are handed over.',
          'Rent is paid to account number 40817265, sort code 12-34-56.'
        ]
      ]
    ]
  ],
  [
    'Rules of the tenancy',
    [
      [
        '3. The tenant agrees',
        [
          'To keep the flat clean and to report damage within two days.',
          'Not to alter walls, floors or fittings without written consent.',
          'To keep noise low between ten at night and seven in the morning.',
          'To return every key on the last day of the tenancy.'
        ]
      ],
      [
        '4. The landlord agrees',
        [
          'To keep the structure, heating and plumbing in good repair.',
          'To give a day of notice before a visit, except in an emergency.',
          'To return the deposit within ten days, less agreed deductions.'
        ]
      ],
      [
        '5. Ending the tenancy',
        ['Either side may end it with two months of written notice', 'after the first six months.']
      ]
    ]
  ],
  [
    'Inventory',
    [
      [
        'Living room',
        ['One sofa, fabric, grey', 'One dining table with four chairs', 'Two curtains and a rail']
      ],
      ['Kitchen', ['Oven and hob', 'Fridge with freezer drawer', 'Washing machine']],
      ['Bedroom', ['Double bed frame and mattress', 'Wardrobe with two doors', 'Bedside cabinet']]
    ]
  ]
]

function heading(page: PDFPage, title: string, bold: PDFFont, font: PDFFont): void {
  page.drawText(title, { x: 64, y: 770, size: 22, font: bold, color: ink })
  page.drawText('Alder Row Homes  |  Flat 3, 27 Quarry Street', { x: 64, y: 750, size: 10, font, color: muted })
  page.drawRectangle({ x: 64, y: 736, width: 467, height: 1.5, color: accent })
}

export async function samplePacket(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle('Sample tenancy packet')
  doc.setAuthor('Alder Row Homes')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const total = PAGES.length + 1
  const number = (page: PDFPage, n: number): void =>
    page.drawText(`Page ${n} of ${total}`, { x: 272, y: 40, size: 9, font, color: muted })

  PAGES.forEach(([title, sections], i) => {
    const page = doc.addPage([595, 842])
    heading(page, title, bold, font)
    let y = 700
    for (const [name, lines] of sections) {
      page.drawText(name, { x: 64, y, size: 14, font: bold, color: ink })
      y -= 26
      for (const line of lines) {
        page.drawText(line, { x: 64, y, size: 11.5, font, color: ink })
        y -= 19
      }
      y -= 18
    }
    number(page, i + 1)
  })

  const page = doc.addPage([595, 842])
  heading(page, 'Signatures', bold, font)
  page.drawText('Both sides have read this agreement and accept it.', { x: 64, y: 700, size: 11.5, font, color: ink })
  const form = doc.getForm()
  ;['Tenant name', 'Date of signing', 'Landlord name'].forEach((label, i) => {
    const y = 630 - i * 58
    page.drawText(label, { x: 64, y: y + 28, size: 10, font, color: muted })
    form.createTextField(label).addToPage(page, { x: 64, y, width: 260, height: 22, borderColor: rule })
  })
  form.createCheckBox('Keys received').addToPage(page, { x: 64, y: 450, width: 16, height: 16, borderColor: rule })
  page.drawText('I have received the keys', { x: 90, y: 454, size: 11.5, font, color: ink })
  for (const [label, x] of [['Tenant signature', 64], ['Landlord signature', 320]] as const) {
    page.drawLine({ start: { x, y: 360 }, end: { x: x + 211, y: 360 }, thickness: 0.8, color: ink })
    page.drawText(label, { x, y: 346, size: 10, font, color: muted })
  }
  number(page, total)
  return doc.save()
}
