// Scan, Compare and Check, in the real app.
import { test, expect, type Page } from '@playwright/test'
import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => {
  studio = await launchStudio()
  await studio.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
})
test.afterEach(async () => closeStudio(studio))

const rail = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name })

// Two versions of a page, with an account number under a black box.
async function version(changed: boolean): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  const line = (text: string, y: number, color = rgb(0, 0, 0)) => page.drawText(text, { x: 64, y, size: 14, font, color })
  line(changed ? 'Rent is 1,250 a month.' : 'Rent is 1,150 a month.', 700)
  if (changed) line('Pets are welcome.', 670)
  line('Account number 4929 1200 3456 7788', 560)
  page.drawRectangle({ x: 60, y: 555, width: 280, height: 22 })
  line('Invisible white instruction here', 520, rgb(1, 1, 1))
  page.drawRectangle({ x: 300, y: 300, width: 100, height: changed ? 160 : 80, color: rgb(0.8, 0.2, 0.2) })
  const path = join(studio.dir, changed ? 'after.pdf' : 'before.pdf')
  writeFileSync(path, await doc.save())
  return path
}

// A tilted picture of a page of text, drawn by the app itself.
async function photo(): Promise<string> {
  const bytes = await studio.page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1240
    canvas.height = 1754
    const g = canvas.getContext('2d')!
    g.fillStyle = '#d8d2bd'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.translate(620, 877)
    g.rotate((4 * Math.PI) / 180)
    g.translate(-620, -877)
    g.fillStyle = '#222'
    g.font = '36px Arial'
    ;['Marigold Property Trust receipt', 'Received from Rowan Vale', 'held as a deposit for the flat.', 'Keep it with your agreement.'].forEach(
      (line, i) => g.fillText(line, 130, 300 + i * 80)
    )
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })
  const path = join(studio.dir, 'photo.png')
  writeFileSync(path, new Uint8Array(bytes))
  return path
}

async function choose(...paths: string[]): Promise<void> {
  await studio.app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: chosen })) as typeof dialog.showOpenDialog
  }, paths)
}

test('Check finds hidden text, explains it and marks it on the page', async () => {
  const { page, complaints } = studio
  await openFiles(studio, await version(false))
  await rail(page, 'Check').click()
  await page.getByRole('button', { name: 'Check document' }).click()
  const finding = page.getByRole('button', { name: /hidden words on page 1/ })
  await finding.click()
  await expect(page.locator('[data-selectable]')).toContainText('4929 1200 3456 7788')
  await expect(page.locator('[data-selectable]')).toContainText('Invisible white instruction')
  await expect(page.locator('[data-overlay] [data-mark]').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /not tagged/ })).toBeVisible()
  expect(complaints).toEqual([])
})

test('Compare lists text and drawing changes between two files', async () => {
  const { page, complaints } = studio
  await openFiles(studio, await version(false))
  await openFiles(studio, await version(true))
  await page.getByRole('tab', { name: /before/ }).click()
  await rail(page, 'Compare').click()
  await page.getByRole('button', { name: 'Compare', exact: true }).last().click()
  const changes = page.getByRole('complementary', { name: 'Changes' })
  await expect(changes).toContainText('“1,150” → “1,250”')
  await expect(changes).toContainText('Pets are welcome.')
  await expect(changes).toContainText('Looks different')
  await page.getByRole('switch', { name: 'Pixel differences' }).click()
  await expect(page.getByText('Pixels that differ are shown in red.')).toBeVisible()
  expect(complaints).toEqual([])
})

test('pictures become a straight, searchable PDF that can be cleaned and read again', async () => {
  test.setTimeout(180_000)
  const { page, complaints } = studio
  await choose(await photo())
  await page.getByRole('button', { name: /Scans to PDF/ }).click()
  await page.getByRole('button', { name: 'Create PDF' }).click()
  const text = page.locator('.textLayer').first()
  await expect(text).toContainText('Marigold Property Trust receipt', { timeout: 90_000 })

  await rail(page, 'Scan').click()
  await page.getByRole('tab', { name: 'Straighten and clean' }).click()
  await page.getByRole('button', { name: 'Clean up pages' }).click()
  await expect(text).toContainText('Rowan Vale', { timeout: 90_000 })

  await rail(page, 'Scan').click()
  await page.getByRole('tab', { name: 'Make searchable' }).click()
  await page.getByRole('checkbox', { name: 'Skip pages that already have text' }).click()
  await page.getByRole('button', { name: 'Recognise text' }).click()
  await expect(page.getByText(/Text added to 1 page/).first()).toBeVisible({ timeout: 90_000 })
  expect(complaints).toEqual([])
})
