// The Protect and Edit tasks, in the app.
import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

const shots = join(__dirname, '../../test-results/layout')
const EMAIL = 'rowan.vale@example.com'

async function sample(dir: string): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  page.drawText('Harbour Lane tenancy record', { x: 64, y: 760, size: 20, font })
  page.drawText(`Email: ${EMAIL}`, { x: 64, y: 720, size: 14, font })
  page.drawText('Rent is paid monthly.', { x: 64, y: 690, size: 14, font })
  doc.setAuthor('Marigold Property Trust')
  const path = join(dir, 'private.pdf')
  writeFileSync(path, await doc.save())
  return path
}

async function start(task: 'Protect' | 'Edit'): Promise<void> {
  const { page, dir, app } = studio
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
  await openFiles(studio, await sample(dir))
  await expect(page.getByRole('tab', { name: 'private.pdf' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name: task }).click()
  await expect(page.getByRole('toolbar', { name: task })).toBeVisible()
}

// The text of the document on show.
const textNow = (): Promise<string> =>
  studio.page.evaluate(async () => {
    const { sessions } = (window as any).studioTest
    const doc = sessions.getState().sessions[0].doc
    let all = ''
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent()
      all += content.items.map((i: any) => i.str).join(' ') + '\n'
    }
    return all
  })

test('finds an email, reviews it and removes it for good', async () => {
  test.setTimeout(90000)
  const { page, dir, app, complaints } = studio
  await start('Protect')
  const panel = page.getByRole('complementary', { name: 'Options' })
  await panel.getByRole('button', { name: 'Find private details' }).click()
  await expect(panel.getByRole('checkbox', { name: new RegExp(EMAIL) })).toBeChecked()
  await panel.getByRole('button', { name: 'Mark 1' }).click()
  await expect(page.locator('[data-mark="redact"]')).toHaveCount(1)
  await page.screenshot({ path: join(shots, 'protect-marked-1024x700.png') })
  await page.getByRole('toolbar', { name: 'Protect' }).getByRole('button', { name: /^Apply/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText('Done. Save the document').first()).toBeVisible({ timeout: 60000 })
  const text = await textNow()
  expect(text).not.toContain('rowan')
  // Recognition gives the rest of the page back as text.
  expect(text).toContain('tenancy')

  const out = join(dir, 'redacted.pdf')
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: chosen })) as typeof dialog.showSaveDialog
  }, out)
  await page.keyboard.press('Control+Shift+s')
  await expect.poll(() => { try { return readFileSync(out).length > 0 } catch { return false } }).toBe(true)
  expect(readFileSync(out).toString('latin1')).not.toContain(EMAIL)
  expect(complaints).toEqual([])
})

test('a dragged mask with a label is applied', async () => {
  test.setTimeout(90000)
  const { page } = studio
  await start('Protect')
  const panel = page.getByRole('complementary', { name: 'Options' })
  await panel.getByRole('radio', { name: 'Mask with colour' }).click()
  await panel.getByRole('textbox', { name: 'Label (optional)' }).fill('HIDDEN')
  const sheet = (await page.locator('[data-page="1"]').boundingBox())!
  const y = sheet.y + sheet.height * (1 - 725 / 842)
  await page.mouse.move(sheet.x + sheet.width * 0.09, y - 8)
  await page.mouse.down()
  await page.mouse.move(sheet.x + sheet.width * 0.6, y + 10, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('[data-mark="mask"]')).toContainText('HIDDEN')
  await panel.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText('Done. Save the document').first()).toBeVisible({ timeout: 60000 })
  expect(await textNow()).not.toContain('rowan')
})

test('protects with a password, removes metadata and changes a line', async () => {
  const { page, complaints } = studio
  await start('Protect')
  const bar = page.getByRole('toolbar', { name: 'Protect' })
  await bar.getByRole('button', { name: 'Remove metadata' }).click()
  await expect(page.getByRole('dialog')).toContainText('Marigold Property Trust')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove all' }).click()
  await expect(page.getByText('Metadata removed.').first()).toBeVisible()

  await bar.getByRole('button', { name: 'Password and permissions' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Password to open (optional)').fill('open-me')
  await dialog.getByLabel('Type it again').fill('open-me')
  await page.screenshot({ path: join(shots, 'protect-password-1024x700.png') })
  await dialog.getByRole('button', { name: 'Protect' }).click()
  await expect(page.getByText('Protected. Save').first()).toBeVisible()

  await page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Edit text' }).click()
  await page.getByRole('button', { name: 'Edit line: Rent is paid monthly.' }).click()
  await page.getByRole('textbox', { name: 'Line' }).fill('Rent is paid weekly.')
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect.poll(textNow).toContain('weekly')
  expect(await textNow()).not.toContain('monthly')
  await page.screenshot({ path: join(shots, 'edit-1024x700.png') })
  expect(complaints).toEqual([])
})
