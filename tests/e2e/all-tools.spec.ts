// Every tool the area specs do not reach, used through the interface, with the
// result read back from the bytes it leaves behind.
import { test, expect, type Locator, type Page } from '@playwright/test'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, StandardFonts } from '@cantoo/pdf-lib'
import JSZip from 'jszip'
import forge from 'node-forge'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync, crc32 } from 'node:zlib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => {
  studio = await launchStudio()
})
test.afterEach(async () => closeStudio(studio))

// ---- files to work on ----

function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): Buffer {
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) rows.set(pixel(x, y), y * (width * 3 + 1) + 1 + x * 3)
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8
  head[9] = 2
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const colours = png(900, 700, (x, y) => [(x * 7 + y) % 256, (y * 3) % 256, ((x * y) >> 3) % 256])

// Three pages of words, a picture and bookmarks.
async function report(dir: string, name = 'report.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const image = await doc.embedPng(colours)
  for (let i = 1; i <= 3; i++) {
    const page = doc.addPage([595, 842])
    page.drawText(`Quarterly report part ${i}`, { x: 64, y: 780, size: 20, font })
    page.drawText(`Harbour figures for section ${i} are steady.`, { x: 64, y: 740, size: 12, font })
    page.drawText('Contact: maya.stone@example.com', { x: 64, y: 715, size: 12, font })
    if (i === 1) page.drawImage(image, { x: 64, y: 380, width: 360, height: 280 })
  }
  const path = join(dir, name)
  writeFileSync(path, await doc.save())
  return path
}

// ---- reading results ----

const bytesNow = async (page: Page): Promise<Uint8Array> =>
  Uint8Array.from(
    await page.evaluate(() => {
      const { sessions } = (window as any).studioTest
      const { sessions: all, activeId } = sessions.getState()
      return Array.from(all.find((s: any) => s.id === activeId).bytes as Uint8Array)
    })
  )

const revision = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const { sessions } = (window as any).studioTest
    const { sessions: all, activeId } = sessions.getState()
    return all.find((s: any) => s.id === activeId).revision
  })

// Does it, and waits for the document to have changed.
async function changes(page: Page, act: () => Promise<unknown>): Promise<void> {
  const before = await revision(page)
  await act()
  await expect.poll(() => revision(page), { timeout: 30000 }).not.toBe(before)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function textOf(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), password }).promise
  const pages: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent()
    pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '))
  }
  await doc.loadingTask.destroy()
  return pages
}

async function annots(bytes: Uint8Array, at = 0): Promise<string[]> {
  const doc = await PDFDocument.load(bytes)
  const list = doc.getPage(at).node.Annots()
  return (list?.asArray() ?? []).map((ref) =>
    String(doc.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))).slice(1)
  )
}

// Every byte of the file, with its compressed streams opened too.
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  let all = Buffer.from(bytes).toString('latin1')
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream) {
      try {
        all += Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')
      } catch {
        // A picture's own filter; it holds no text.
      }
    } else all += String(object)
  }
  return all
}

// ---- driving the app ----

async function answers(save?: string, open?: string[]): Promise<void> {
  await studio.app.evaluate(
    ({ dialog }, { save, open }) => {
      if (save) dialog.showSaveDialog = (async () => ({ canceled: false, filePath: save })) as typeof dialog.showSaveDialog
      if (open) dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: open })) as typeof dialog.showOpenDialog
    },
    { save, open }
  )
}

const size = (width: number, height: number) =>
  studio.app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])

const task = (name: string) =>
  studio.page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name }).click()
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const toolbar = (name: string) => studio.page.getByRole('toolbar', { name })
const options = () => studio.page.getByRole('complementary', { name: 'Options' })
const dialog = () => studio.page.getByRole('dialog')

async function choose(scope: Page | Locator, label: string, option: string): Promise<void> {
  await scope.getByRole('combobox', { name: label }).click()
  await studio.page.getByRole('option', { name: option, exact: true }).click()
}

// A place on a page as shares of its width and height, scrolled into view.
async function at(x: number, y: number, number = 1): Promise<[number, number]> {
  const sheet = studio.page.locator(`[data-page="${number}"]`)
  await sheet.waitFor()
  const box = (await sheet.boundingBox())!
  return [box.x + box.width * x, box.y + box.height * y]
}
const click = async (x: number, y: number) => studio.page.mouse.click(...(await at(x, y)))
async function drag(from: [number, number], to: [number, number]): Promise<void> {
  const { mouse } = studio.page
  await mouse.move(...(await at(...from)))
  await mouse.down()
  await mouse.move(...(await at(...to)), { steps: 5 })
  await mouse.up()
}
const fitPage = () => studio.page.keyboard.press('Control+0')

async function open(path: string): Promise<void> {
  await openFiles(studio, path)
  await expect(studio.page.locator('[data-page="1"] canvas').first()).toBeVisible()
}

async function selectWords(words: string): Promise<void> {
  const box = (await studio.page.locator('[data-page="1"] .textLayer span', { hasText: words }).boundingBox())!
  const { mouse } = studio.page
  await mouse.move(box.x + 1, box.y + box.height / 2)
  await mouse.down()
  await mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 6 })
  await mouse.up()
}

async function saveTo(path: string): Promise<Uint8Array> {
  await answers(path)
  await studio.page.keyboard.press('Control+Shift+S')
  await expect.poll(() => existsSync(path) && statSync(path).size > 0).toBe(true)
  await expect.poll(() => studio.page.evaluate(() => {
    const { sessions } = (window as any).studioTest
    const { sessions: all, activeId } = sessions.getState()
    return all.find((s: any) => s.id === activeId).dirty
  })).toBe(false)
  return new Uint8Array(readFileSync(path))
}

// ---- the sample ----

test('the sample opens from Home and holds what the tools are tried on', async () => {
  const { page, complaints } = studio
  await size(1024, 700)
  await button(page, 'Try with a sample').click()
  await expect(page.getByRole('tab', { name: 'Sample tenancy packet.pdf' })).toBeVisible()
  const bytes = await bytesNow(page)
  const text = (await textOf(bytes)).join(' ')
  expect(text).toContain('sam.okafor@example.com')
  expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(4)
  expect(complaints).toEqual([])
})

// ---- comment, fill and sign, measure ----

test('every comment shape and markup, with undo, redo and a saved file', async () => {
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Comment')
  await fitPage()
  const tool = (name: string) => button(toolbar('Comment'), name).click()

  await tool('Underline')
  await changes(page, () => selectWords('Quarterly report'))
  await tool('Strikethrough')
  await changes(page, () => selectWords('Harbour figures'))
  await tool('Ellipse')
  await changes(page, () => drag([0.6, 0.6], [0.8, 0.7]))
  await tool('Line')
  await changes(page, () => drag([0.1, 0.75], [0.4, 0.75]))
  await tool('Arrow')
  await changes(page, () => drag([0.1, 0.8], [0.4, 0.85]))
  await tool('Stamp')
  await changes(page, () => click(0.7, 0.3))
  const want = ['Underline', 'StrikeOut', 'Circle', 'Line', 'Line', 'Stamp']
  expect(await annots(await bytesNow(page))).toEqual(want)

  await changes(page, () => page.keyboard.press('Control+z'))
  expect(await annots(await bytesNow(page))).toEqual(want.slice(0, -1))
  await changes(page, () => page.keyboard.press('Control+y'))
  const saved = await saveTo(join(dir, 'commented.pdf'))
  expect(await annots(saved)).toEqual(want)
  expect(complaints).toEqual([])
})

test('fill and sign: marks, text, date, a drawn signature and photographed initials land on the page', async () => {
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Fill & sign')
  await fitPage()
  const tool = (name: string) => button(toolbar('Fill and sign'), name).click()
  const stamps = async (number = 0) => (await annots(await bytesNow(page), number)).length

  let count = 0
  for (const [name, y] of [['Tick', 0.62], ['Cross', 0.66], ['Dot', 0.7], ['Date', 0.74]] as const) {
    await tool(name)
    await changes(page, () => click(0.2, y))
    expect(await stamps()).toBe(++count)
  }
  await tool('Type text')
  await click(0.5, 0.65)
  await page.getByRole('textbox', { name: 'Text to add' }).fill('Filled by hand')
  await changes(page, () => page.keyboard.press('Enter'))
  expect(await stamps()).toBe(++count)

  await button(options(), 'New signature').click()
  const draw = page.getByRole('dialog', { name: 'New signature' })
  const pad = (await draw.getByRole('img', { name: 'Draw your signature here' }).boundingBox())!
  await page.mouse.move(pad.x + 30, pad.y + pad.height / 2)
  await page.mouse.down()
  await page.mouse.move(pad.x + 120, pad.y + 30, { steps: 8 })
  await page.mouse.move(pad.x + 220, pad.y + pad.height - 30, { steps: 8 })
  await page.mouse.up()
  await button(draw, 'Use signature').click()
  await expect(draw).toHaveCount(0)
  await changes(page, () => click(0.35, 0.86))
  expect(await stamps()).toBe(++count)

  // A photo of dark strokes on grey paper.
  const photo = join(dir, 'photo.png')
  writeFileSync(photo, png(400, 200, (x, y) => (x > 60 && x < 320 && Math.abs(y - 100 - Math.sin(x / 20) * 30) < 7 ? [30, 30, 40] : [196, 192, 184])))
  await answers(undefined, [photo])
  await button(options(), 'New initials').click()
  const initials = page.getByRole('dialog', { name: 'New initials' })
  await initials.getByRole('tab', { name: 'Photo' }).click()
  await button(initials, 'Choose a photo').click()
  await expect(initials.getByRole('slider', { name: 'Threshold' })).toBeVisible()
  await button(initials, 'Use initials').click()
  await expect(initials).toHaveCount(0)
  await options().getByRole('radio', { name: 'All pages' }).click()
  await changes(page, () => click(0.75, 0.86))
  for (const number of [1, 2]) expect(await stamps(number)).toBe(1)

  // The photo's grey paper is gone: the placed picture has a transparent ground.
  const raw = await everything(await bytesNow(page))
  expect(raw).toContain('/SMask')

  await changes(page, () => button(options(), 'Make permanent').click())
  const saved = await saveTo(join(dir, 'signed.pdf'))
  expect((await annots(saved)).filter((a) => a === 'Stamp' || a === 'FreeText')).toEqual([])
  const doc = await PDFDocument.load(saved)
  expect(doc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).keys().length).toBeGreaterThan(1)
  expect(complaints).toEqual([])
})

test('measure: a perimeter against a calibrated scale', async () => {
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Measure')
  await fitPage()
  const tool = (name: string) => button(toolbar('Measure'), name).click()
  await tool('Set the scale')
  await click(0.2, 0.6)
  await click(0.4, 0.6)
  await button(options(), 'Set scale').click()
  await tool('Perimeter')
  await click(0.2, 0.7)
  await click(0.4, 0.7)
  await click(0.4, 0.8)
  await changes(page, () => page.keyboard.press('Enter'))
  await expect(options().getByRole('list', { name: 'Measurements' })).toContainText(' m')
  expect(await annots(await bytesNow(page))).toEqual(['PolyLine'])
  expect(complaints).toEqual([])
})

// ---- edit ----

test('edit: text and pictures are added, changed and removed, with links and a header', async () => {
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Edit')
  await fitPage()
  const tool = (name: string) => button(toolbar('Edit'), name).click()

  await tool('Add text')
  await options().getByRole('textbox', { name: 'Text to add' }).fill('Approved for release')
  await changes(page, () => click(0.1, 0.62))
  expect((await textOf(await bytesNow(page)))[0]).toContain('Approved for release')

  await tool('Edit text')
  await page.getByRole('button', { name: /^Edit line: Harbour figures/ }).first().click()
  await options().getByRole('textbox', { name: 'Line' }).fill('Harbour figures were revised.')
  await changes(page, () => button(options(), 'Replace').click())
  let text = (await textOf(await bytesNow(page)))[0]
  expect(text).toContain('Harbour figures were revised.')
  expect(text).not.toContain('are steady')
  await page.getByRole('button', { name: /^Edit line: Harbour figures/ }).first().click()
  await changes(page, () => button(options(), 'Delete line').click())
  expect((await textOf(await bytesNow(page)))[0]).not.toContain('Harbour figures')

  const picture = join(dir, 'square.png')
  writeFileSync(picture, png(120, 120, () => [194, 65, 45]))
  await answers(undefined, [picture])
  await tool('Add picture')
  await expect(options().getByText('Ready to place: square.png')).toBeVisible()
  await changes(page, () => drag([0.6, 0.6], [0.8, 0.75]))

  await tool('Move or replace pictures')
  const first = page.getByRole('button', { name: 'Picture 2 on page 1' })
  const before = (await first.boundingBox())!
  await changes(page, async () => {
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
    await page.mouse.down()
    await page.mouse.move(before.x + before.width / 2 - 80, before.y + before.height / 2 + 40, { steps: 5 })
    await page.mouse.up()
  })
  await expect.poll(async () => (await first.boundingBox())?.x).toBeLessThan(before.x - 40)
  await first.click()
  await answers(undefined, [picture])
  await changes(page, () => button(options(), 'Replace picture').click())
  await page.getByRole('button', { name: 'Picture 2 on page 1' }).click()
  await changes(page, () => button(options(), 'Delete picture').click())
  await expect(page.getByRole('button', { name: /^Picture \d on page 1$/ })).toHaveCount(1)

  await tool('Links')
  await drag([0.1, 0.65], [0.4, 0.68])
  await options().getByRole('textbox', { name: 'Web address, or page number' }).fill('example.com/terms')
  await changes(page, () => button(options(), 'Add link').click())
  expect(await annots(await bytesNow(page))).toContain('Link')
  await page.getByRole('button', { name: 'Link: https://example.com/terms' }).click()
  await changes(page, () => button(options(), 'Remove link').click())
  expect(await annots(await bytesNow(page))).not.toContain('Link')

  await tool('Header, footer and watermark')
  await dialog().getByRole('textbox', { name: 'Header, centre' }).fill('Internal copy')
  await dialog().getByRole('textbox', { name: 'Footer, right' }).fill('{page} of {pages}')
  await dialog().getByRole('textbox', { name: 'Watermark text' }).fill('DRAFT')
  await changes(page, () => button(dialog(), 'Add').click())
  const saved = await saveTo(join(dir, 'edited.pdf'))
  text = (await textOf(saved))[1]
  expect(text).toContain('Internal copy')
  expect(text).toContain('2 of 3')
  expect(text).toContain('DRAFT')
  expect(complaints).toEqual([])
})

// ---- protect ----

test('blur and marked text are gone from the saved bytes; a password goes on and comes off', async () => {
  test.setTimeout(120000)
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Protect')
  await fitPage()
  await button(toolbar('Protect'), 'Blur tool').click()
  await expect(options().getByRole('radio', { name: 'Blur' })).toBeChecked()
  await expect(options().getByText('For secrets, use Black out.', { exact: false })).toBeVisible()
  await button(toolbar('Protect'), 'Mark an area').click() // off, so text can be selected
  await selectWords('maya.stone')
  await button(toolbar('Protect'), 'Mark selected text').click()
  await expect(options().getByRole('region', { name: 'Marks' })).toContainText('Blur, page 1')
  await options().getByRole('region', { name: 'Marks' }).getByRole('button', { name: 'Apply' }).click()
  await button(dialog(), 'Apply').click()
  await expect(page.getByText('Done. Save the document').first()).toBeVisible({ timeout: 90000 })

  const path = join(dir, 'redacted.pdf')
  const saved = await saveTo(path)
  expect(readFileSync(path).includes('maya.stone')).toBe(false)
  expect(await everything(saved)).not.toContain('maya.stone')
  expect((await textOf(saved)).join(' ')).not.toContain('maya.stone')
  expect((await textOf(saved)).join(' ').replace(/\s+/g, ' ')).toContain('Quarterly report')

  await button(options(), 'Password and permissions').click()
  await dialog().getByLabel('Password to open (optional)').fill('harbour-7')
  await dialog().getByLabel('Type it again').fill('harbour-7')
  await changes(page, () => button(dialog(), 'Protect').click())
  const locked = await saveTo(join(dir, 'locked.pdf'))
  await expect(getDocument({ data: locked.slice() }).promise).rejects.toThrow()
  expect((await textOf(locked, 'harbour-7'))[1].replace(/\s+/g, ' ')).toContain('Quarterly report part 2')

  await button(options(), 'Remove password').click()
  await dialog().getByLabel('Password', { exact: true }).fill('harbour-7')
  await changes(page, () => button(dialog(), 'Remove').click())
  expect((await textOf(await saveTo(join(dir, 'open.pdf'))))[1].replace(/\s+/g, ' ')).toContain('Quarterly report part 2')
  expect(complaints.filter((line) => !/password/i.test(line))).toEqual([])
})

function certificate(): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(2020, 0, 1)
  cert.validity.notAfter = new Date(2040, 0, 1)
  const who = [{ name: 'commonName', value: 'Rowan Vale' }]
  cert.setSubject(who)
  cert.setIssuer(who)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'letmein', { algorithm: '3des' })
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'latin1')
}

test('edit, then sign with a certificate as the last step, and the signature checks out', async () => {
  test.setTimeout(90000)
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  const p12 = join(dir, 'me.p12')
  writeFileSync(p12, certificate())

  // Across areas: a comment, a page turned, the file compressed, then signed.
  await task('Comment')
  await fitPage()
  await button(toolbar('Comment'), 'Rectangle').click()
  await changes(page, () => drag([0.1, 0.6], [0.4, 0.7]))
  await task('Pages')
  await page.getByRole('option').nth(2).click()
  await changes(page, () => button(toolbar('Pages'), 'Rotate right').click())
  await task('Convert')
  await page.getByRole('list', { name: 'Convert a PDF' }).getByRole('button', { name: /Compress/ }).click()
  await changes(page, async () => {
    await button(dialog(), 'Compress').click()
    await button(page.getByRole('dialog', { name: 'Compressed' }), 'Done').click()
  })

  await task('Protect')
  await button(options(), 'Sign with certificate').click()
  await answers(undefined, [p12])
  await button(dialog(), 'Choose certificate (.pfx, .p12)').click()
  await dialog().getByLabel('Certificate password').fill('letmein')
  const path = join(dir, 'certified.pdf')
  await answers(path)
  await button(dialog(), 'Sign and save').click()
  await expect.poll(() => existsSync(path), { timeout: 60000 }).toBe(true)

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(options(), 'Check signatures').click()
  await expect(dialog()).toContainText('Rowan Vale')
  await expect(dialog()).toContainText('Signed content is unchanged')
  await expect(dialog()).not.toContainText('added to after')
  await button(dialog(), 'Close').first().click()

  // The saved file reopens with everything in it.
  const saved = new Uint8Array(readFileSync(path))
  expect(await annots(saved)).toContain('Square')
  expect((await PDFDocument.load(saved)).getPage(2).getRotation().angle).toBe(90)
  await page.keyboard.press('Control+w')
  await open(path)
  await task('Protect')
  await button(options(), 'Check signatures').click()
  await expect(dialog()).toContainText('Signed content is unchanged')
  expect(complaints).toEqual([])
})

// ---- pages ----

test('pages: insert, crop, resize, stamp and split', async () => {
  test.setTimeout(90000)
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Pages')
  const tiles = page.getByRole('listbox', { name: 'Pages' }).getByRole('option')
  const tool = (name: string) => button(toolbar('Pages'), name).click()
  const doc = async () => PDFDocument.load(await bytesNow(page))

  await tool('Insert pages')
  await page.getByRole('menuitem', { name: 'Blank page' }).click()
  await changes(page, () => button(dialog(), 'Insert').click())
  await expect(tiles).toHaveCount(4)

  await answers(undefined, [await report(dir, 'more.pdf')])
  await tool('Insert pages')
  await changes(page, () => page.getByRole('menuitem', { name: 'Pages from a PDF' }).click())
  await expect(tiles).toHaveCount(7)

  await tiles.nth(0).click()
  await changes(page, () => tool('Duplicate'))
  await expect(tiles).toHaveCount(8)

  await tiles.nth(0).click()
  await tool('Crop')
  await dialog().getByLabel('Trim left (mm)', { exact: true }).fill('20')
  await page.keyboard.press('Tab')
  await changes(page, () => button(dialog(), 'Crop').click())
  expect((await doc()).getPage(0).getCropBox().width).toBeCloseTo(595 - (20 * 72) / 25.4, 0)

  await tiles.nth(1).click()
  await tool('Resize')
  await choose(dialog(), 'Paper', 'A5')
  await changes(page, () => button(dialog(), 'Resize').click())
  expect((await doc()).getPage(1).getWidth()).toBeCloseTo(419.53, 0)

  await tiles.nth(2).click()
  await tool('Watermark')
  await changes(page, () => button(dialog(), 'Add').click())
  expect((await textOf(await bytesNow(page)))[2]).toContain('CONFIDENTIAL')

  await page.keyboard.press('Escape')
  await tool('Page numbers')
  await dialog().getByRole('textbox', { name: /^Pages/ }).fill('')
  await changes(page, () => button(dialog(), 'Add').click())
  expect((await textOf(await bytesNow(page)))[7]).toMatch(/\b8\b/)

  // Drag the last page to the front.
  const last = await textOf(await bytesNow(page))
  await changes(page, () => tiles.nth(7).dragTo(tiles.nth(0), { targetPosition: { x: 10, y: 40 } }))
  expect((await textOf(await bytesNow(page)))[0]).toBe(last[7])

  const out = join(dir, 'parts')
  mkdirSync(out)
  await answers(undefined, [out])
  await tool('Split')
  await dialog().getByRole('radio', { name: 'Page ranges' }).click()
  await dialog().getByLabel('One file for each range, such as 1-3, 4-6').fill('1-3, 4-8')
  await button(dialog(), 'Split').click()
  await expect(page.getByText('2 files were saved.')).toBeVisible()
  await button(dialog(), 'Done').click()
  const parts = readdirSync(out).sort()
  expect(parts).toHaveLength(2)
  expect((await PDFDocument.load(readFileSync(join(out, parts[1])))).getPageCount()).toBe(5)

  await tool('Merge')
  await answers(undefined, [join(out, parts[0])])
  await button(dialog(), 'Add files').click()
  await expect(dialog()).toContainText('11 pages in all')
  await button(dialog(), 'Merge').click()
  await expect(page.getByRole('tab', { name: 'merged.pdf' })).toBeVisible()
  expect((await textOf(await bytesNow(page))).length).toBe(11)
  expect(complaints).toEqual([])
})

// ---- convert ----

test('convert: every output is written and reads back', async () => {
  test.setTimeout(120000)
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Convert')
  const card = (name: string) => page.getByRole('list', { name: 'Convert a PDF' }).getByRole('button', { name: new RegExp(name) }).click()
  const finish = async () => {
    await expect(page.getByRole('dialog', { name: 'Saved' })).toBeVisible({ timeout: 60000 })
    await button(dialog(), 'Done').click()
  }

  const docx = join(dir, 'out.docx')
  await answers(docx)
  await card('PDF to Word')
  await button(dialog(), 'Convert').click()
  await finish()
  const zip = await JSZip.loadAsync(readFileSync(docx))
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']) expect(zip.file(part), part).not.toBeNull()
  const words = (await zip.file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '')
  expect(words).toContain('Quarterly report part 1')
  expect(words).toContain('Harbour figures for section 3 are steady.')
  expect(Object.keys(zip.files).some((f) => /^word\/media\//.test(f))).toBe(true)

  const txt = join(dir, 'out.txt')
  await answers(txt)
  await card('PDF to text')
  await button(dialog(), 'Convert').click()
  await finish()
  expect(readFileSync(txt, 'utf8')).toContain('Harbour figures for section 2')

  for (const format of ['PNG', 'JPEG']) {
    const folder = join(dir, format)
    mkdirSync(folder)
    await answers(undefined, [folder])
    await card('PDF to pictures')
    await choose(dialog(), 'Format', format)
    await button(dialog(), 'Convert').click()
    await finish()
    const files = readdirSync(folder)
    expect(files).toHaveLength(3)
    const head = readFileSync(join(folder, files[0])).subarray(0, 2).toString('hex')
    expect(head).toBe(format === 'PNG' ? '8950' : 'ffd8')
  }

  const picture = join(dir, 'extracted.png')
  await answers(picture)
  await card('Extract pictures')
  await button(dialog(), 'Extract').click()
  await finish()
  expect(readFileSync(picture).readUInt32BE(16)).toBe(900)

  // Each level leaves a file that still reads.
  for (const level of ['Light', 'Strong']) {
    const before = (await bytesNow(page)).length
    await card('Compress')
    await dialog().getByRole('radio', { name: new RegExp(`^${level}`) }).click()
    await button(dialog(), 'Compress').click()
    await expect(page.getByRole('dialog', { name: /Compressed|Already small/ })).toBeVisible({ timeout: 60000 })
    await button(dialog(), 'Done').click()
    const after = await bytesNow(page)
    expect(after.length).toBeLessThanOrEqual(before)
    expect((await textOf(after))[0]).toContain('Quarterly report')
  }
  expect((await bytesNow(page)).length).toBeLessThan(statSync(join(dir, 'report.pdf')).size)
  expect(complaints).toEqual([])
})

test('batch: every action writes its results', async () => {
  test.setTimeout(120000)
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  await task('Batch')
  await answers(undefined, [await report(dir, 'one.pdf'), await report(dir, 'two.pdf')])
  await button(page, 'Add PDFs').click()
  await expect(page.getByRole('list', { name: 'Files' }).getByRole('listitem')).toHaveCount(2)
  const actions: [string, RegExp, number][] = [
    ['Compress', /-compressed\.pdf$/, 2],
    ['Convert to Word', /\.docx$/, 2],
    ['Convert to text', /\.txt$/, 2],
    ['Convert to pictures', /\.png$/, 6],
    ['Add a watermark', /-watermarked\.pdf$/, 2],
    ['Add page numbers', /-numbered\.pdf$/, 2],
    ['Set a password', /-protected\.pdf$/, 2]
  ]
  for (const [action, pattern, count] of actions) {
    const folder = join(dir, action.replace(/ /g, '-'))
    mkdirSync(folder)
    await choose(page, 'What to do', action)
    if (action === 'Set a password') await page.getByLabel('Password for the new files').fill('harbour-7')
    await answers(undefined, [folder])
    await button(page, 'Choose folder and run').click()
    await expect(page.getByRole('list', { name: 'Files' }).getByRole('status').filter({ hasText: 'Done' })).toHaveCount(2, { timeout: 60000 })
    const files = readdirSync(folder)
    expect(files.filter((f) => pattern.test(f)), action).toHaveLength(count)
    const first = new Uint8Array(readFileSync(join(folder, files.sort()[0])))
    if (action.startsWith('Add')) expect((await textOf(first))[0].length).toBeGreaterThan(0)
    if (action === 'Set a password') expect((await textOf(first, 'harbour-7'))[0]).toContain('Quarterly')
  }
  // Chromium notes that a menu opened while a field still had the focus.
  expect(complaints.filter((line) => !line.startsWith('Blocked aria-hidden'))).toEqual([])
})

// ---- scan and check ----

test('scan: a page that is only a picture of words becomes searchable, offline; check saves its report', async () => {
  test.setTimeout(120000)
  const { page, dir, complaints } = studio
  await size(1280, 900)
  await open(await report(dir))
  // A picture of words, drawn by the page itself.
  const picture = Uint8Array.from(
    await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1240, height: 1754 })
      const context = canvas.getContext('2d')!
      context.fillStyle = 'white'
      context.fillRect(0, 0, 1240, 1754)
      context.fillStyle = 'black'
      context.font = '48px Arial'
      context.fillText('Receipt from Quarry Street', 120, 200)
      context.fillText('Deposit received with thanks', 120, 300)
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)))
      return Array.from(new Uint8Array(await blob.arrayBuffer()))
    })
  )
  const doc = await PDFDocument.create()
  doc.addPage([595, 842]).drawImage(await doc.embedPng(picture), { x: 0, y: 0, width: 595, height: 842 })
  const path = join(dir, 'scan.pdf')
  writeFileSync(path, await doc.save())
  await open(path)
  await task('Scan')
  await page.getByRole('tab', { name: 'Make searchable' }).click()
  await changes(page, () => button(page, 'Recognise text').click())
  const saved = await saveTo(join(dir, 'searchable.pdf'))
  expect((await textOf(saved))[0].replace(/\s+/g, ' ')).toContain('Quarry Street')

  await task('Check')
  await button(options(), 'Check document').click()
  await expect(button(options(), 'Check again')).toBeVisible({ timeout: 60000 })
  const txt = join(dir, 'check.txt')
  await answers(txt)
  await button(options(), 'Save report').click()
  await expect.poll(() => existsSync(txt)).toBe(true)
  expect(readFileSync(txt, 'utf8')).toContain('searchable.pdf')
  expect(complaints).toEqual([])
})

// ---- the Home cards ----

test('every Home card takes a file and arrives at its tool', async () => {
  test.setTimeout(120000)
  const { page, dir, complaints } = studio
  await size(1024, 700)
  const one = await report(dir, 'one.pdf')
  const two = await report(dir, 'two.pdf')
  const picture = join(dir, 'picture.png')
  writeFileSync(picture, colours)
  const cards = page.getByRole('list', { name: 'Tools' }).getByRole('button')
  const titles = await cards.locator('span:nth-child(2)').allInnerTexts()
  const arrives: Record<string, [string[], () => Locator]> = {
    Merge: [[one, two], () => page.getByRole('dialog', { name: 'Merge PDFs' })],
    Split: [[one], () => page.getByRole('dialog', { name: 'Split into several files' })],
    Compress: [[one], () => page.getByRole('dialog', { name: 'Compress' })],
    'PDF to Word': [[one], () => page.getByRole('dialog', { name: 'PDF to Word' })],
    'Images to PDF': [[picture], () => page.getByRole('dialog', { name: 'Pictures to PDF' })],
    // Nothing is saved yet, so it asks for a signature first.
    Sign: [[one], () => page.getByRole('dialog', { name: 'New signature' })],
    'Recognise text (OCR)': [[one], () => page.getByRole('tab', { name: 'Make searchable' })],
    'Scans to PDF': [[picture], () => page.getByRole('list', { name: 'Pictures' })],
    'Compare files': [[one, two], () => page.getByRole('navigation', { name: 'Tasks' }).locator('[aria-current="page"]', { hasText: 'Compare' })],
    'Check a PDF': [[one], () => button(options(), 'Check document')],
    'Redact and mask': [[one], () => toolbar('Protect')],
    'Protect with password': [[one], () => page.getByRole('dialog', { name: 'Password and permissions' })],
    'Remove password': [[one], () => page.getByRole('dialog', { name: 'Remove password' })],
    'Remove metadata': [[one], () => page.getByRole('dialog', { name: 'Remove metadata' })],
    'Certificate signature': [[one], () => page.getByRole('dialog', { name: 'Sign with certificate' })],
    'Edit PDF': [[one], () => toolbar('Edit')]
  }
  expect([...titles].sort()).toEqual(Object.keys(arrives).sort())
  for (const title of titles) {
    const [files, there] = arrives[title]
    await answers(undefined, files)
    await cards.filter({ has: page.getByText(title, { exact: true }) }).click()
    await expect(there(), title).toBeVisible()
    // Back to Home with nothing open.
    if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.evaluate(() => (window as any).studioTest.sessions.setState({ sessions: [], activeId: null, task: 'read' }))
  }
  expect(complaints).toEqual([])
})
