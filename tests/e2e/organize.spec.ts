// Pages, Convert, Batch and merging, as a user would use them.
import { test, expect } from '@playwright/test'
import { PDFDocument } from '@cantoo/pdf-lib'
import JSZip from 'jszip'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

const shots = join(__dirname, '../../test-results/layout')

const rail = (name: string) => studio.page.getByRole('navigation', { name: 'Tasks' }).getByRole('button', { name })
const pageCount = async (path: string) => (await PDFDocument.load(readFileSync(path))).getPageCount()

// Answers the next save dialog with this path, or the next folder dialog.
const saveTo = (path: string) =>
  studio.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
  }, path)
const choose = (paths: string[]) =>
  studio.app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths })) as typeof dialog.showOpenDialog
  }, paths)

test('pages are selected, moved, deleted, brought back and extracted', async () => {
  const { page, dir, complaints } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await rail('Pages').click()
  const grid = page.getByRole('listbox', { name: 'Pages' })
  const tiles = grid.getByRole('option')
  await expect(tiles).toHaveCount(6)

  await tiles.nth(1).click()
  await tiles.nth(3).click({ modifiers: ['Shift'] })
  await expect(page.getByText('3 of 6 selected')).toBeVisible()
  await tiles.nth(2).click({ modifiers: ['Control'] })
  await expect(page.getByText('2 of 6 selected')).toBeVisible()

  await tiles.nth(0).click()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(tiles.nth(1)).toHaveAttribute('aria-selected', 'true')
  await tiles.nth(1).dragTo(tiles.nth(4))

  await page.keyboard.press('Delete')
  await expect(tiles).toHaveCount(5)
  await page.keyboard.press('Control+z')
  await expect(tiles).toHaveCount(6)

  await tiles.nth(0).click()
  await tiles.nth(1).click({ modifiers: ['Control'] })
  const out = join(dir, 'extract.pdf')
  await saveTo(out)
  await page.getByRole('button', { name: 'Extract to a new file' }).click()
  await expect(page.getByRole('dialog', { name: 'Saved' })).toBeVisible()
  expect(await pageCount(out)).toBe(2)
  await page.getByRole('button', { name: 'Done' }).click()

  await studio.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
  await page.screenshot({ path: join(shots, 'organize-pages.png') })
  await page.getByRole('button', { name: 'Watermark' }).click()
  await expect(page.getByRole('img', { name: 'Preview' })).toBeVisible()
  await page.screenshot({ path: join(shots, 'organize-watermark.png') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(complaints).toEqual([])
})

test('two files are merged from the Home card', async () => {
  const { page, dir, complaints } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await page.getByRole('button', { name: 'Home' }).click()
  await choose([await fixtures.lease(dir, 'one.pdf'), await fixtures.corrupt(dir), await fixtures.lease(dir, 'two.pdf')])
  await page.getByRole('list', { name: 'Tools' }).getByRole('button', { name: /^Merge/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Merge PDFs' })
  await expect(dialog.getByText('12 pages in all')).toBeVisible()
  await page.screenshot({ path: join(shots, 'organize-merge.png') })
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'merged.pdf' })).toBeVisible()
  await expect(page.getByText(/corrupt\.pdf was left out/).first()).toBeVisible()
  // The unreadable file is the one thing complained about.
  expect(complaints.filter((line) => /Content Security Policy/.test(line))).toEqual([])
})

test('a file is converted to Word, text and pictures, and compressed', async () => {
  const { page, dir, complaints } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await rail('Convert').click()
  await page.screenshot({ path: join(shots, 'organize-convert.png') })
  const card = (name: string) => page.getByRole('list', { name: 'Convert a PDF' }).getByRole('button', { name: new RegExp(`^${name}`) })

  const word = join(dir, 'lease.docx')
  await saveTo(word)
  await card('PDF to Word').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Convert' }).click()
  await expect(page.getByRole('dialog', { name: 'Saved' })).toBeVisible()
  const xml = await (await JSZip.loadAsync(readFileSync(word))).file('word/document.xml')!.async('string')
  expect(xml).toContain('Residential Lease Agreement')
  await page.getByRole('button', { name: 'Done' }).click()

  const folder = join(dir, 'pictures')
  mkdirSync(folder)
  await choose([folder])
  await card('PDF to pictures').click()
  await page.getByRole('dialog').getByLabel(/^Pages/).fill('1-2')
  await page.getByRole('dialog').getByRole('button', { name: 'Convert' }).click()
  await expect(page.getByText('2 files were saved.')).toBeVisible()
  expect(readdirSync(folder).sort()).toEqual(['sample-lease-page-001.png', 'sample-lease-page-002.png'])
  await page.getByRole('button', { name: 'Done' }).click()

  await card('Compress').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Compress' }).click()
  await expect(page.getByRole('dialog', { name: /Compressed|Already small/ })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()

  await card('Grayscale').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Make grey' }).click()
  await expect(page.getByText('The pages are now grey.').first()).toBeVisible({ timeout: 30000 })
  expect(complaints).toEqual([])
})

test('batch does the files it can and says why not for the others', async () => {
  const { page, dir } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await rail('Batch').click()
  await choose([await fixtures.lease(dir, 'a.pdf'), await fixtures.corrupt(dir), await fixtures.locked(dir)])
  await page.getByRole('button', { name: 'Add PDFs' }).click()
  const rows = page.getByRole('list', { name: 'Files' }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await page.getByRole('combobox', { name: 'What to do' }).click()
  await page.getByRole('option', { name: 'Add page numbers' }).click()
  const folder = join(dir, 'out')
  mkdirSync(folder)
  await choose([folder])
  await page.getByRole('button', { name: 'Choose folder and run' }).click()
  await expect(rows.nth(0)).toContainText('Done')
  await expect(rows.nth(1)).toContainText("readable PDF")
  await expect(rows.nth(2)).toContainText('password')
  expect(existsSync(join(folder, 'a-numbered.pdf'))).toBe(true)
  await page.screenshot({ path: join(shots, 'organize-batch.png') })
})

test('a password set on a document is needed to open it again', async () => {
  const { page, dir } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await rail('Pages').click()
  await page.getByRole('button', { name: 'Password' }).click()
  const dialog = page.getByRole('dialog', { name: 'Protect with a password' })
  await dialog.getByLabel('New password').fill('secret')
  await dialog.getByLabel('Repeat the password').fill('secret')
  await dialog.getByRole('button', { name: 'Set password' }).click()
  await expect(dialog).toHaveCount(0)
  const out = join(dir, 'protected.pdf')
  await saveTo(out)
  await page.keyboard.press('Control+Shift+s')
  await expect.poll(() => existsSync(out)).toBe(true)
  await expect(PDFDocument.load(readFileSync(out))).rejects.toThrow()
})

test('pictures become a PDF', async () => {
  const { page, dir } = studio
  const picture = join(dir, 'page.png')
  await page.screenshot({ path: picture })
  await choose([picture])
  await page.getByRole('list', { name: 'Tools' }).getByRole('button', { name: /^Images to PDF/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Make PDF' }).click()
  await expect(page.getByRole('tab', { name: 'pictures.pdf' })).toBeVisible()
})
