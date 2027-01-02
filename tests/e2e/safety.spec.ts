// What is lost or left behind, checked on the bytes the app writes.
import { test, expect } from '@playwright/test'
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts } from '@cantoo/pdf-lib'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

// A JPEG 1600 by 800, dark on the left, that says a camera was held another way.
async function turnedJpeg(orientation: number): Promise<Buffer> {
  const url = await studio.page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 800
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 1600, 800)
    context.fillStyle = '#000000'
    context.fillRect(0, 0, 400, 800)
    return canvas.toDataURL('image/jpeg', 1)
  })
  const jpeg = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0])
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const head = Buffer.from([0xff, 0xe1, 0, body.length + 2])
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)])
}

for (const orientation of [3, 6]) {
  test(`compress leaves a JPEG marked with orientation ${orientation} the way the PDF shows it`, async () => {
    const { page, dir, app } = studio
    const jpeg = await turnedJpeg(orientation)
    const doc = await PDFDocument.create()
    const image = await doc.embedJpg(jpeg)
    doc.addPage([200, 100]).drawImage(image, { x: 0, y: 0, width: 200, height: 100 })
    const path = join(dir, 'photo.pdf')
    writeFileSync(path, await doc.save())
    await openFiles(studio, path)
    await page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name: 'Convert' }).click()
    await page.getByRole('list', { name: 'Convert a PDF' }).getByRole('button', { name: /^Compress/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Compress' }).click()
    await expect(page.getByRole('dialog', { name: 'Compressed' })).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()
    const out = join(dir, 'small.pdf')
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
    }, out)
    await page.keyboard.press('Control+Shift+S')
    await expect(page.getByRole('tab', { name: 'small.pdf' })).toBeVisible()

    const saved = await PDFDocument.load(readFileSync(out))
    const picture = saved.context
      .enumerateIndirectObjects()
      .map(([, o]) => o)
      .find((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))!
    const size = (key: string) => (picture.dict.lookup(PDFName.of(key)) as PDFNumber).asNumber()
    expect(size('Width') / size('Height')).toBeCloseTo(2, 1)
    expect(size('Width')).toBeLessThan(1600)
    // The brightness near the left edge, near the right edge and near the top.
    const samples = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: 'image/jpeg' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      const at = (x: number, y: number) => context.getImageData(x * bitmap.width, y * bitmap.height, 1, 1).data[0]
      return [at(0.1, 0.5), at(0.9, 0.5), at(0.5, 0.1)]
    }, [...picture.contents])
    expect(samples[0]).toBeLessThan(40)
    expect(samples[1]).toBeGreaterThan(215)
    expect(samples[2]).toBeGreaterThan(215)
  })
}

test('text being typed in a form field is saved with Ctrl+S', async () => {
  const { page, dir, complaints } = studio
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const sheet = doc.addPage([400, 400])
  doc.getForm().createTextField('Tenant').addToPage(sheet, { x: 40, y: 300, width: 200, height: 24, font })
  const path = join(dir, 'form.pdf')
  writeFileSync(path, await doc.save())
  await openFiles(studio, path)
  await page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name: 'Fill & sign' }).click()
  await page.getByRole('textbox', { name: 'Tenant' }).fill('Rowan Vale')
  await expect(page.getByRole('img', { name: 'Unsaved changes' })).toBeVisible()
  await page.keyboard.press('Control+s')
  await page.getByRole('dialog', { name: 'Replace the original file?' }).getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByRole('img', { name: 'Unsaved changes' })).toHaveCount(0)
  const saved = await PDFDocument.load(readFileSync(path))
  expect(saved.getForm().getTextField('Tenant').getText()).toBe('Rowan Vale')
  expect(complaints).toEqual([])
})
