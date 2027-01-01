import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures, LOCKED_PASSWORD } from '../fixtures/make-fixtures'

let app: ElectronApplication
let page: Page
let dir: string
// Anything the page or a worker complains about.
let complaints: string[]

const UNREADABLE = "This file isn't a readable PDF."

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-doc-'))
  app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`], colorScheme: null })
  page = await app.firstWindow()
  complaints = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  page.on('pageerror', (error) => complaints.push(String(error)))
  await expect(page.getByRole('banner')).toBeVisible()
})

test.afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

// Answers the next file dialogs, then presses Open as a user would.
async function chooseInDialog(...paths: string[]): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: chosen })) as typeof dialog.showOpenDialog
  }, paths)
}

async function open(...paths: string[]): Promise<void> {
  await chooseInDialog(...paths)
  await page.keyboard.press('Control+o')
}

const tabs = (): ReturnType<Page['getByRole']> => page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab')
const tab = (name: string) => page.getByRole('tab', { name })
const toasts = () => page.locator('[data-toast-message]')
const preview = () => page.getByRole('img', { name: /Preview of page 1/ })
const recentNames = () => page.evaluate(async () => (await window.studio.listRecents()).map((r) => r.name))

// True once the preview canvas has something other than blank paper on it.
const hasInk = () =>
  preview().evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    for (let i = 0; i < data.length; i += 4) if (data[i] < 160 && data[i + 3] > 0) return true
    return false
  })

test('a PDF opens as a tab with a preview and its details, with no complaints', async () => {
  await open(await fixtures.lease(dir))
  await expect(tab('sample-lease.pdf')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('contentinfo')).toContainText('Page 1 of 6')
  await expect.poll(hasInk).toBe(true)
  expect(complaints).toEqual([])
})

test('empty, corrupt and fake files each say so, add no tab and leave the open one working', async () => {
  await open(await fixtures.lease(dir))
  await expect(tabs()).toHaveCount(1)
  let shown = 0
  for (const make of [fixtures.empty, fixtures.corrupt, fixtures.fake]) {
    await open(await make(dir))
    await expect(toasts().filter({ hasText: UNREADABLE })).toHaveCount(++shown)
    await expect(tabs()).toHaveCount(1)
  }
  await expect.poll(recentNames).toEqual(['sample-lease.pdf'])
  await expect.poll(hasInk).toBe(true)
  await page.getByRole('button', { name: 'Home' }).click()
  await tab('sample-lease.pdf').click()
  await expect(preview()).toBeVisible()
})

test('a locked file asks for its password and says when it is wrong', async () => {
  await open(await fixtures.locked(dir))
  const dialog = page.getByRole('dialog', { name: 'Password required' })
  await expect(dialog).toContainText('locked.pdf')
  await expect(dialog).not.toContainText('Wrong password')
  const field = dialog.getByLabel('Password', { exact: true })
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('type', 'password')

  await field.fill('guess')
  await field.press('Enter')
  await expect(dialog).toContainText('Wrong password')
  await expect(tabs()).toHaveCount(0)

  await field.fill(LOCKED_PASSWORD)
  await dialog.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(tab('locked.pdf')).toBeVisible()
  await expect.poll(hasInk).toBe(true)
})

test('cancelling the password prompt adds no tab and says nothing', async () => {
  await open(await fixtures.locked(dir))
  const dialog = page.getByRole('dialog', { name: 'Password required' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(tabs()).toHaveCount(0)
  await expect(toasts()).toHaveCount(0)
  // The file is fine, so it stays in the list and can be tried again.
  await expect(page.getByRole('button', { name: /locked\.pdf/ })).toBeVisible()
  await page.getByRole('button', { name: /locked\.pdf/ }).click()
  await expect(dialog).toBeVisible()
})

test('a scanned page renders', async () => {
  await open(await fixtures.scanned(dir))
  await expect.poll(hasInk).toBe(true)
})

test('the bundled character maps and standard fonts load', async () => {
  await open(await fixtures.foreign(dir))
  await expect.poll(hasInk).toBe(true)
  // A failed load is reported a moment after the rest of the page is drawn.
  await page.waitForTimeout(1000)
  // The Japanese font itself is not ours to supply; Windows may or may not have it.
  expect(complaints.filter((text) => !text.includes('Cannot load system font'))).toEqual([])
})

test('the same path twice focuses the tab, and Ctrl+W closes it', async () => {
  const lease = await fixtures.lease(dir)
  const scanned = await fixtures.scanned(dir)
  await open(lease)
  await open(scanned)
  await expect(tabs()).toHaveCount(2)
  await open(lease)
  await expect(tabs()).toHaveCount(2)
  await expect(tab('sample-lease.pdf')).toHaveAttribute('aria-selected', 'true')
  // Arrow keys move along the tabs.
  await tab('sample-lease.pdf').press('ArrowRight')
  await expect(tab('scanned.pdf')).toBeFocused()
  await expect(tab('scanned.pdf')).toHaveAttribute('aria-selected', 'true')
  await tab('scanned.pdf').press('ArrowLeft')
  await expect(tab('sample-lease.pdf')).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Control+w')
  await expect(tabs()).toHaveText(['scanned.pdf'])
  await page.getByRole('button', { name: 'Close scanned.pdf' }).click()
  await expect(page.getByRole('button', { name: 'Open PDF' })).toBeVisible()
  // With nothing open, Ctrl+W must not close the window.
  await page.keyboard.press('Control+w')
  await page.waitForTimeout(300)
  expect(app.windows()).toHaveLength(1)
})

test('home lists recent files, searches them and opens one', async () => {
  await open(await fixtures.lease(dir))
  await open(await fixtures.scanned(dir))
  await page.getByRole('button', { name: 'Home' }).click()
  const recent = page.getByRole('list', { name: 'Recent files' }).getByRole('button')
  await expect(recent).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Search recent files' }).fill('lease')
  await expect(recent).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Search recent files' }).fill('zebra')
  await expect(page.getByText('No recent files match')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search recent files' }).fill('')
  await recent.filter({ hasText: 'sample-lease.pdf' }).click()
  await expect(tab('sample-lease.pdf')).toHaveAttribute('aria-selected', 'true')
  await expect(tabs()).toHaveCount(2)
})

test('dropping files anywhere on the window opens them', async () => {
  // A file input gives real File objects, which a synthetic drop can carry.
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.id = 'source'
    input.multiple = true
    input.hidden = true
    document.body.append(input)
  })
  await page.setInputFiles('#source', [await fixtures.lease(dir), await fixtures.scanned(dir)])
  await page.evaluate(() => {
    const transfer = new DataTransfer()
    for (const file of (document.getElementById('source') as HTMLInputElement).files!) transfer.items.add(file)
    const fire = (type: string) =>
      document.querySelector('header')!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
    fire('dragenter')
    ;(window as any).dropNow = () => fire('drop')
  })
  await expect(page.getByText('Drop PDFs to open')).toBeVisible()
  await page.evaluate(() => (window as any).dropNow())
  await expect(page.getByText('Drop PDFs to open')).toBeHidden()
  await expect(tabs()).toHaveText(['sample-lease.pdf', 'scanned.pdf'])
})

test('Ctrl+K runs commands and the appearance dialog changes the theme', async () => {
  await open(await fixtures.lease(dir))
  await expect(tabs()).toHaveCount(1)
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox').fill('appearance')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Appearance' })
  await dialog.getByRole('radio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await dialog.getByRole('radio', { name: 'Teal' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'teal')
  await dialog.getByRole('radio', { name: 'Compact' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await dialog.getByRole('radio', { name: 'Dots' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-bg', 'dots')
  expect(await page.evaluate(() => window.studio.getAppearance())).toEqual({
    mode: 'dark',
    accent: 'teal',
    density: 'compact',
    background: 'dots'
  })
  // A shortcut must not close the document behind the dialog.
  await page.keyboard.press('Control+w')
  await page.getByRole('button', { name: 'Done' }).click()
  // The shortcuts work again at once, while the dialog is still fading out.
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('combobox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tabs()).toHaveCount(1)
})

test('the side panels collapse below 1200 px and can be shown again', async () => {
  const size = (width: number) =>
    app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 800), width)
  await size(1400)
  await open(await fixtures.lease(dir))
  const details = page.getByRole('complementary', { name: 'Document details' })
  const actions = page.getByRole('complementary', { name: 'Options' })
  await expect(details).toBeVisible()
  await expect(actions).toBeVisible()
  await size(1100)
  await expect(details).toBeHidden()
  await expect(actions).toBeHidden()
  await page.getByRole('button', { name: 'Document details' }).click()
  await expect(details).toBeVisible()
  // The choice holds across tabs.
  await open(await fixtures.scanned(dir))
  await expect(tabs()).toHaveCount(2)
  await expect(details).toBeVisible()
  await expect(actions).toBeHidden()
  await size(1400)
  await expect(actions).toBeVisible()
})
