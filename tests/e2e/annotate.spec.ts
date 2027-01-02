// Comment, Fill & sign and Measure in the real app.
import { test, expect, type Page } from '@playwright/test'
import { PDFDict, PDFDocument, PDFName, PDFArray, PDFNumber, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

const shots = join(__dirname, '../../test-results/layout')

// A form with a printed line and boxes but no fields, turned and cropped.
async function form(dir: string, turn = 0): Promise<string> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Name', { x: 60, y: 640, size: 12, font })
  page.drawLine({ start: { x: 110, y: 640 }, end: { x: 360, y: 640 }, thickness: 1 })
  page.drawRectangle({ x: 110, y: 560, width: 250, height: 28, borderWidth: 1, borderColor: rgb(0, 0, 0) })
  page.drawRectangle({ x: 110, y: 520, width: 12, height: 12, borderWidth: 1, borderColor: rgb(0, 0, 0) })
  page.setCropBox(20, 30, 560, 740)
  page.setRotation(degrees(turn))
  const path = join(dir, `form-${turn}.pdf`)
  writeFileSync(path, await doc.save())
  return path
}

const bytes = (page: Page) =>
  page.evaluate(() => {
    const { sessions } = (window as any).studioTest
    const { sessions: all, activeId } = sessions.getState()
    return Array.from(all.find((s: any) => s.id === activeId).bytes as Uint8Array)
  })

async function annotations(page: Page) {
  const doc = await PDFDocument.load(Uint8Array.from(await bytes(page)))
  const list = doc.getPage(0).node.Annots()
  return (list?.asArray() ?? []).map((ref) => {
    const dict = doc.context.lookup(ref, PDFDict)
    return {
      subtype: String(dict.get(PDFName.of('Subtype'))).slice(1),
      rect: (dict.lookup(PDFName.of('Rect'), PDFArray).asArray() as PDFNumber[]).map((n) => n.asNumber())
    }
  })
}

const subtypes = async (page: Page) => (await annotations(page)).map((a) => a.subtype)
const tool = (page: Page, toolbar: string, name: string) =>
  page.getByRole('toolbar', { name: toolbar }).getByRole('button', { name, exact: true })

async function sheet(page: Page) {
  const box = await page.locator('[data-page="1"]').boundingBox()
  return box!
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const box = await sheet(page)
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 })
  await page.mouse.up()
}

const click = async (page: Page, x: number, y: number) => {
  const box = await sheet(page)
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
}

async function task(page: Page, name: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name }).click()
}

test('comments: highlight, shapes, text, reply and delete, saved as annotations', async () => {
  const { page, dir, complaints } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await task(page, 'Comment')

  await tool(page, 'Comment', 'Highlight').click()
  const words = await page.locator('[data-page="1"] .textLayer span', { hasText: 'Parties and premises' }).boundingBox()
  await page.mouse.move(words!.x + 1, words!.y + words!.height / 2)
  await page.mouse.down()
  await page.mouse.move(words!.x + words!.width - 1, words!.y + words!.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => subtypes(page)).toContain('Highlight')

  await tool(page, 'Comment', 'Rectangle').click()
  await drag(page, [0.2, 0.5], [0.5, 0.6])
  await expect.poll(() => subtypes(page)).toContain('Square')

  await tool(page, 'Comment', 'Pen').click()
  await drag(page, [0.2, 0.42], [0.4, 0.46])
  await expect.poll(() => subtypes(page)).toContain('Ink')

  await tool(page, 'Comment', 'Text box').click()
  await click(page, 0.6, 0.44)
  await page.getByRole('textbox', { name: 'Text to add' }).fill('Checked')
  await page.keyboard.press('Enter')
  await expect.poll(() => subtypes(page)).toContain('FreeText')

  await tool(page, 'Comment', 'Note').click()
  await click(page, 0.8, 0.3)
  await page.getByRole('textbox', { name: 'Note' }).fill('Please confirm the date')
  await page.getByRole('button', { name: 'Add note' }).click()
  const list = page.getByRole('list', { name: 'Comments' })
  await expect(list.getByText('Please confirm the date')).toBeVisible()

  const note = list.getByRole('listitem').filter({ hasText: 'Please confirm the date' })
  await note.getByRole('button', { name: 'Reply' }).click()
  await note.getByRole('textbox', { name: 'Reply' }).fill('Confirmed')
  await note.getByRole('button', { name: 'Send' }).click()
  await expect(note.getByText('Confirmed')).toBeVisible()
  await page.screenshot({ path: join(shots, 'comment.png') })

  await note.getByRole('button', { name: 'Delete note' }).click()
  await expect.poll(() => subtypes(page)).not.toContain('Text')
  expect(complaints).toEqual([])
})

test('a shape lands where it is drawn on a turned, cropped page', async () => {
  const { page, dir } = studio
  await openFiles(studio, await form(dir, 90))
  await task(page, 'Comment')
  await tool(page, 'Comment', 'Rectangle').click()
  await drag(page, [0.25, 0.25], [0.5, 0.5])
  await expect.poll(() => subtypes(page)).toContain('Square')
  const [x0, y0, x1, y1] = (await annotations(page))[0].rect
  // Turned a quarter, across the screen is up the page, and down it is across.
  expect(x0).toBeCloseTo(20 + 0.25 * 560, -1)
  expect(x1).toBeCloseTo(20 + 0.5 * 560, -1)
  expect(y0).toBeCloseTo(30 + 0.25 * 740, -1)
  expect(y1).toBeCloseTo(30 + 0.5 * 740, -1)
})

test('fill and sign: find fields, fill them, sign by typing, and keep the signature', async () => {
  const { page, dir, complaints } = studio
  await openFiles(studio, await form(dir))
  await task(page, 'Fill & sign')
  await page.getByRole('button', { name: 'Find fields on this page' }).click()
  await page.getByRole('button', { name: 'Create 3 fields' }).click()
  const name = page.locator('[data-overlay] input[aria-label="Field 1"]')
  await name.fill('Rowan Vale')
  await name.press('Enter')
  await expect
    .poll(async () => {
      const doc = await PDFDocument.load(Uint8Array.from(await bytes(page)))
      return doc.getForm().getTextField('Field 1').getText()
    })
    .toBe('Rowan Vale')

  await tool(page, 'Fill and sign', 'Place signature').click()
  const dialog = page.getByRole('dialog', { name: 'New signature' })
  await dialog.getByRole('tab', { name: 'Type' }).click()
  await dialog.getByRole('textbox', { name: 'Your name' }).fill('Rowan Vale')
  await page.screenshot({ path: join(shots, 'signature-dialog.png') })
  await dialog.getByRole('button', { name: 'Use signature' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Use Rowan Vale' })).toBeVisible()
  await click(page, 0.4, 0.55)
  await expect.poll(() => subtypes(page)).toContain('Stamp')
  expect(await page.evaluate(() => window.studio.annotate.listSignatures().then((all) => all.length))).toBe(1)

  await page.getByRole('button', { name: 'Make permanent' }).click()
  await expect.poll(() => subtypes(page)).not.toContain('Stamp')
  await page.screenshot({ path: join(shots, 'fill.png') })
  expect(complaints).toEqual([])
})

test('a drawn signature and a photographed one can be made', async () => {
  const { app, page, dir } = studio
  await openFiles(studio, await form(dir))
  await task(page, 'Fill & sign')
  await page.getByRole('button', { name: 'New signature' }).click()
  const dialog = page.getByRole('dialog', { name: 'New signature' })
  const pad = (await dialog.getByRole('img', { name: 'Draw your signature here' }).boundingBox())!
  await page.mouse.move(pad.x + 40, pad.y + 60)
  await page.mouse.down()
  await page.mouse.move(pad.x + 200, pad.y + 90, { steps: 8 })
  await page.mouse.up()
  await dialog.getByRole('button', { name: 'Use signature' }).click()
  await expect(dialog).toHaveCount(0)

  // A photo of a dark bar on grey paper.
  const photo = join(dir, 'photo.png')
  const data = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 200 })
    const context = canvas.getContext('2d')!
    context.fillStyle = '#c9c4ba'
    context.fillRect(0, 0, 400, 200)
    context.fillStyle = '#222'
    context.fillRect(60, 90, 260, 12)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })
  writeFileSync(photo, Buffer.from(data))
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, photo)
  await page.getByRole('button', { name: 'New initials' }).click()
  const initials = page.getByRole('dialog', { name: 'New initials' })
  await initials.getByRole('tab', { name: 'Photo' }).click()
  await initials.getByRole('button', { name: 'Choose a photo' }).click()
  await expect(initials.getByRole('slider', { name: 'Threshold' })).toBeVisible()
  await page.screenshot({ path: join(shots, 'signature-photo.png') })
  await initials.getByRole('button', { name: 'Use initials' }).click()
  await expect(initials).toHaveCount(0)
  expect(await page.evaluate(() => window.studio.annotate.listSignatures().then((all) => all.map((s) => s.kind)))).toEqual([
    'signature',
    'initials'
  ])
})

test('measure: a distance and an area are written on the page', async () => {
  const { page, dir, complaints } = studio
  await openFiles(studio, await form(dir))
  await task(page, 'Measure')
  await tool(page, 'Measure', 'Distance').click()
  await click(page, 0.2, 0.5)
  await click(page, 0.6, 0.5)
  await expect.poll(() => subtypes(page)).toContain('Line')
  await tool(page, 'Measure', 'Area').click()
  await click(page, 0.2, 0.55)
  await click(page, 0.5, 0.55)
  await click(page, 0.5, 0.65)
  await page.keyboard.press('Enter')
  await expect.poll(() => subtypes(page)).toContain('Polygon')
  await expect(page.getByRole('list', { name: 'Measurements' }).getByRole('listitem')).toHaveCount(2)
  await page.screenshot({ path: join(shots, 'measure.png') })
  expect(complaints).toEqual([])
})
