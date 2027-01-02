import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

let app: ElectronApplication
let page: Page
let dir: string
let complaints: string[]

const resize = (width: number, height = 800) =>
  app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h), [width, height])

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-find-'))
  app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`], colorScheme: null })
  page = await app.firstWindow()
  complaints = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  page.on('pageerror', (error) => complaints.push(String(error)))
  await expect(page.getByRole('banner')).toBeVisible()
  await resize(1280)
})

test.afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

async function open(path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, path)
  await page.keyboard.press('Control+o')
  await expect(sheet(1).locator('canvas')).toBeVisible()
}

const sheet = (n: number) => page.locator(`[data-page="${n}"]`)
const panel = () => page.getByRole('complementary', { name: 'Options' })
const panelTab = (name: string) => panel().getByRole('tab', { name, exact: true })
const box = () => panel().getByRole('searchbox', { name: 'Find in document' })
const count = () => panel().getByTestId('find-count')
const marks = () => page.locator('[data-match]')
const current = () => page.locator('[data-match="current"]')
const pageBox = () => page.getByRole('textbox', { name: 'Page number' })
const NO_TEXT = 'No searchable text in this file.'

async function find(text: string): Promise<void> {
  await page.keyboard.press('Control+f')
  await expect(box()).toBeFocused()
  await box().fill(text)
}

test('Ctrl+F finds, Enter and Shift+Enter move between highlighted matches', async () => {
  await open(await fixtures.lease(dir))
  await find('tenant')
  await expect(count()).toHaveText(/^1 of \d+$/)
  const all = Number((await count().textContent())!.split(' of ')[1])
  expect(all).toBeGreaterThan(2)
  await expect(current()).toBeInViewport()
  const first = await current().first().boundingBox()

  await box().press('Enter')
  await expect(count()).toHaveText(`2 of ${all}`)
  await expect(current()).toBeInViewport()
  await expect.poll(() => current().first().boundingBox()).not.toEqual(first)
  await box().press('Shift+Enter')
  await expect(count()).toHaveText(`1 of ${all}`)
  // Round from the first to the last, which is pages away.
  await box().press('Shift+Enter')
  await expect(count()).toHaveText(`${all} of ${all}`)
  await expect(current()).toBeInViewport()
  await expect(pageBox()).not.toHaveValue('1')
  await expect(box()).toBeFocused()

  // The highlight lies over the word.
  await box().press('Enter')
  await expect(count()).toHaveText(`1 of ${all}`)
  const word = await current().first().boundingBox()
  const over = await page.evaluate(
    ([x, y]) => document.elementsFromPoint(x, y).find((el) => el.closest('.textLayer'))?.textContent,
    [word!.x + word!.width / 2, word!.y + word!.height / 2]
  )
  expect(over?.toLowerCase()).toContain('tenant')

  // Escape clears and gives the keys back to the pages.
  await box().press('Escape')
  await expect(marks()).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Pages' })).toBeFocused()
  expect(complaints).toEqual([])
})

test('Ctrl+F opens the hidden panel, and Escape puts it away again', async () => {
  await resize(1100)
  await open(await fixtures.lease(dir))
  await expect(panel()).toBeHidden()
  await find('rent')
  await expect(count()).toHaveText(/^1 of \d+$/)
  await page.keyboard.press('Escape')
  await expect(panel()).toBeHidden()
  await expect(marks()).toHaveCount(0)
})

test('the options narrow a search and patterns work, fail and time out politely', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const sheetOne = doc.addPage([595, 842])
  sheetOne.drawText('Rent rent parent', { x: 64, y: 764, size: 14, font })
  sheetOne.drawText(`${'a'.repeat(60)}!`, { x: 64, y: 730, size: 12, font })
  const path = join(dir, 'words.pdf')
  writeFileSync(path, await doc.save())
  await open(path)

  await find('rent')
  await expect(count()).toHaveText('1 of 3')
  await expect(marks()).toHaveCount(3)
  await panel().getByRole('checkbox', { name: 'Whole word' }).check()
  await expect(count()).toHaveText('1 of 2')
  await panel().getByRole('checkbox', { name: 'Match case' }).check()
  await expect(count()).toHaveText('1 of 1')
  await panel().getByRole('checkbox', { name: 'Whole word' }).uncheck()
  await panel().getByRole('checkbox', { name: 'Match case' }).uncheck()

  await panel().getByRole('checkbox', { name: 'Use pattern' }).check()
  await box().fill('p?ar\\w+')
  await expect(count()).toHaveText('1 of 1')
  await box().fill('(')
  await expect(panel().getByRole('alert')).toHaveText("That pattern isn't valid.")
  await expect(marks()).toHaveCount(0)
  await box().fill('z*')
  await expect(count()).toHaveText('No matches')
  await box().fill('(a+)+$')
  await expect(panel().getByRole('alert')).toHaveText('That pattern takes too long.', { timeout: 10_000 })
  // The window stayed alive, and the next search works.
  await box().fill('Re.t')
  await expect(count()).toHaveText('1 of 3')
  expect(complaints).toEqual([])
})

test('a scan says it has no text, to Find and to Count words', async () => {
  await open(await fixtures.scanned(dir))
  await find('lease')
  await expect(panel()).toContainText(NO_TEXT)
  await panelTab('Properties').click()
  await panel().getByRole('button', { name: 'Count words' }).click()
  await expect(panel()).toContainText(NO_TEXT)
})

test('Properties lists what the file says about itself, and counts its words', async () => {
  const path = await fixtures.lease(dir)
  await open(path)
  await page.getByRole('toolbar', { name: 'View' }).getByRole('button', { name: 'Properties' }).click()
  await expect(panel()).toBeHidden()
  await page.getByRole('toolbar', { name: 'View' }).getByRole('button', { name: 'Properties' }).click()
  await expect(panelTab('Properties')).toHaveAttribute('aria-selected', 'true')
  const value = (name: string) => panel().locator(`dt:text-is("${name}") + dd`)
  await expect(value('Name')).toHaveText('sample-lease.pdf')
  await expect(value('Size')).toHaveText(`${Math.round(statSync(path).size / 1024)} KB`)
  await expect(value('Pages')).toHaveText('6')
  await expect(value('Title')).toHaveText('Residential Lease Agreement')
  await expect(value('Author')).toHaveText('Marigold Property Trust')
  await expect(value('Created')).toContainText(String(new Date().getFullYear()))
  await expect(value('Modified')).toContainText(String(new Date().getFullYear()))
  await expect(value('PDF version')).toHaveText(/^\d\.\d$/)
  await panel().getByRole('button', { name: 'Count words' }).click()
  await expect(panel().getByTestId('word-count')).toHaveText(/^\d{3} words$/)
  expect(complaints).toEqual([])
})

test('a long file is searched without freezing, and closing it stops the search', async () => {
  await open(await fixtures.long(dir))
  await find('sheet 1000')
  await expect(count()).toHaveText('1 of 1', { timeout: 30_000 })
  await expect(pageBox()).toHaveValue('1000')
  await expect(current()).toBeInViewport()
  await box().fill('ledger')
  await expect(count()).toHaveText('1000 of 1000')
  await page.keyboard.press('Control+w')
  await expect(page.getByRole('banner')).toBeVisible()
  expect(complaints).toEqual([])
})
