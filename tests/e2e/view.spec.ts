import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

let app: ElectronApplication
let page: Page
let dir: string
let complaints: string[]

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-view-'))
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

async function open(path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, path)
  await page.keyboard.press('Control+o')
  await expect(sheet(1).locator('canvas')).toBeVisible()
}

const sheet = (n: number) => page.locator(`[data-page="${n}"]`)
const pageBox = () => page.getByRole('textbox', { name: 'Page number' })
const zoom = () => page.getByRole('button', { name: /^Zoom level/ })
const button = (name: string) => page.getByRole('button', { name, exact: true })
const rect = (n: number) => sheet(n).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect)
const canvases = () => page.locator('[data-page] canvas').count()
const percent = async () => parseInt((await zoom().textContent())!, 10)

async function goTo(text: string): Promise<void> {
  await pageBox().fill(text)
  await pageBox().press('Enter')
}

test('only the pages near the view are drawn, even after jumping far', async () => {
  await open(await fixtures.long(dir))
  expect(await canvases()).toBeLessThan(10)
  await goTo('900')
  await expect(sheet(900).locator('canvas')).toBeVisible()
  await expect(sheet(900).locator('.textLayer')).toContainText('Ledger sheet 900')
  await expect(pageBox()).toHaveValue('900')
  await expect(sheet(1)).toHaveCount(0)
  expect(await canvases()).toBeLessThan(10)
  // Scrolling moves the page number on.
  await sheet(900).hover()
  await page.mouse.wheel(0, 2 * (await rect(900)).height)
  await expect(pageBox()).toHaveValue('902')
  expect(await canvases()).toBeLessThan(10)
  expect(complaints).toEqual([])
})

test('the page box always leaves a valid page', async () => {
  await open(await fixtures.long(dir))
  await goTo('5')
  await goTo('0')
  await expect(pageBox()).toHaveValue('1')
  await goTo('1001')
  await expect(pageBox()).toHaveValue('1000')
  await expect(sheet(1000).locator('canvas')).toBeVisible()
  await goTo('x')
  await expect(pageBox()).toHaveValue('1000')
  await expect(button('Next page')).toBeDisabled()
  await button('Previous page').click()
  await expect(pageBox()).toHaveValue('999')
})

test('zoom keys, buttons and fit change the size and keep the page', async () => {
  await open(await fixtures.long(dir))
  await goTo('40')
  const fitted = await percent()
  await page.keyboard.press('Control+=')
  await expect.poll(percent).toBeGreaterThan(fitted)
  await page.keyboard.press('Control+-')
  await page.keyboard.press('Control+-')
  await expect.poll(percent).toBeLessThan(fitted)
  await expect(pageBox()).toHaveValue('40')
  await expect(sheet(40).locator('canvas')).toBeVisible()
  await button('Fit page').click()
  await expect(button('Fit page')).toHaveAttribute('aria-pressed', 'true')
  const view = await page.getByRole('region', { name: 'Pages' }).boundingBox()
  await expect.poll(async () => (await rect(40)).height).toBeLessThanOrEqual(view!.height)
  await zoom().click()
  await page.getByRole('menuitem', { name: '100%' }).click()
  await expect.poll(percent).toBe(100)
  // A4 at 100% is 595pt at 96/72 CSS pixels.
  await expect.poll(async () => Math.round((await rect(40)).width)).toBe(793)
})

test('one page, two pages and rotate change what is laid out', async () => {
  await open(await fixtures.lease(dir))
  await button('One page').click()
  await expect(page.locator('[data-page]')).toHaveCount(1)
  await button('Next page').click()
  await expect(sheet(2).locator('canvas')).toBeVisible()
  await expect(page.locator('[data-page]')).toHaveCount(1)

  await button('Two pages').click()
  await expect(sheet(2)).toBeVisible()
  await expect.poll(async () => (await rect(2)).left > (await rect(1)).right).toBe(true)
  expect((await rect(2)).top).toBeCloseTo((await rect(1)).top, 0)
  await button('Next page').click()
  await expect(pageBox()).toHaveValue('3')

  await button('Scroll').click()
  await goTo('1')
  const upright = await rect(1)
  expect(upright.height).toBeGreaterThan(upright.width)
  await button('Rotate').click()
  await expect.poll(async () => (await rect(1)).width > (await rect(1)).height).toBe(true)
  const turned = await rect(1)
  expect(turned.width / turned.height).toBeCloseTo(upright.height / upright.width, 2)
})

test('night paper, rulers, reader view and full screen', async () => {
  await open(await fixtures.lease(dir))
  const paper = sheet(1).locator('[data-paper]')
  await button('Night paper').click()
  await expect(paper).toHaveCSS('filter', /invert/)
  await button('Night paper').click()
  await expect(paper).toHaveCSS('filter', 'none')

  await expect(page.locator('[data-ruler]')).toHaveCount(2)
  const units = page.getByRole('button', { name: /^Ruler units/ })
  await expect(units).toHaveText('in')
  await units.click()
  await expect(units).toHaveText('mm')
  await expect(page.locator('[data-ruler] text').filter({ hasText: /^100$/ }).first()).toBeAttached()
  await button('Rulers').click()
  await expect(page.locator('[data-ruler]')).toHaveCount(0)

  await button('Reader view').click()
  await expect(page.locator('[data-page] canvas')).toHaveCount(0)
  await expect(sheet(1)).toContainText('This agreement is made between Marigold Property Trust (the landlord) and Rowan Vale')
  await goTo('6')
  await expect(sheet(6)).toBeInViewport()
  await expect(button('Rotate')).toBeDisabled()
  await button('Reader view').click()
  await expect(sheet(6).locator('canvas')).toBeVisible()

  const full = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())
  await page.keyboard.press('F11')
  await expect.poll(full).toBe(true)
  await button('Full screen').click()
  await expect.poll(full).toBe(false)
})

test('links jump inside the file, ask before leaving it, and nothing else runs', async () => {
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (url: string) => void opened.push(url)
  })
  const opened = () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)
  await open(await fixtures.links(dir))

  // The file and script links are not there to press.
  await expect(sheet(1).locator('[data-link]')).toHaveCount(2)
  await sheet(1).getByRole('button', { name: 'Link to https://example.com/terms' }).click()
  const dialog = page.getByRole('dialog', { name: 'Open this link?' })
  await expect(dialog).toContainText('https://example.com/terms')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(await opened()).toEqual([])
  await sheet(1).getByRole('button', { name: 'Link to https://example.com/terms' }).click()
  await dialog.getByRole('button', { name: 'Open link' }).click()
  await expect.poll(opened).toEqual(['https://example.com/terms'])

  // The bridge is not a way around the check.
  await expect(page.evaluate(() => window.studio.openLink('file:///C:/x.exe'))).rejects.toThrow('Invalid link')

  await sheet(1).getByRole('button', { name: 'Link to page 3' }).click()
  await expect(pageBox()).toHaveValue('3')
  expect(await opened()).toHaveLength(1)
})

test('the bars fit at the smallest window with both panels open', async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1024, 700))
  await open(await fixtures.long(dir))
  await button('Side panel').click()
  await button('Options').click()
  for (const bar of [page.getByRole('contentinfo'), page.getByRole('toolbar', { name: 'View' })]) {
    expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
})

test('reader view starts at the top and holds a far jump while text arrives', async () => {
  await open(await fixtures.long(dir))
  await button('Reader view').click()
  await expect(sheet(1)).toContainText('Ledger sheet 1')
  const pages = page.getByRole('region', { name: 'Pages' })
  expect(await pages.evaluate((el) => el.scrollTop)).toBe(0)
  await goTo('500')
  await expect(sheet(500)).toContainText('Ledger sheet 500')
  await page.waitForTimeout(500)
  await expect(sheet(500)).toBeInViewport()
  await expect(pageBox()).toHaveValue('500')
})

const pages = () => page.getByRole('region', { name: 'Pages' })
const scrolled = () => pages().evaluate((el) => ({ left: el.scrollLeft, most: el.scrollWidth - el.clientWidth }))
const zoomTo = async (label: string) => {
  await zoom().click()
  await page.getByRole('menuitem', { name: label, exact: true }).click()
  await expect(page.getByRole('menu')).toBeHidden()
  await expect.poll(percent).toBe(parseInt(label, 10))
}

test('the place within a page is kept across tabs and reader view', async () => {
  await open(await fixtures.lease(dir))
  await goTo('2')
  await pages().evaluate((el) => (el.scrollTop += 300))
  await expect.poll(async () => (await rect(2)).top).toBeLessThan((await pages().boundingBox())!.y - 200)
  const before = (await rect(2)).top
  const moved = async () => Math.abs((await rect(2)).top - before)

  await open(await fixtures.scanned(dir))
  // Page 1 of the first file may still be there when `open` looks.
  await expect(page.getByRole('tab', { name: 'scanned.pdf' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'sample-lease.pdf' }).click()
  await expect(sheet(2).locator('canvas')).toBeVisible()
  await expect.poll(moved).toBeLessThan(2)

  await button('Reader view').click()
  await expect(sheet(2)).toContainText('Term and rent')
  await button('Reader view').click()
  await expect(sheet(2).locator('canvas')).toBeVisible()
  await expect.poll(moved).toBeLessThan(2)
})

test('zooming does not recentre a view scrolled sideways', async () => {
  await open(await fixtures.lease(dir))
  await zoomTo('400%')
  // Centred until the user says otherwise.
  const centred = await scrolled()
  expect(Math.abs(centred.left - centred.most / 2)).toBeLessThan(2)
  await pages().evaluate((el) => (el.scrollLeft = 0))
  await page.waitForTimeout(200)
  await page.keyboard.press('Control+=')
  await expect.poll(percent).toBe(500)
  await page.waitForTimeout(200)
  const after = await scrolled()
  expect(after.left).toBeLessThan(after.most / 4)
})

test('zoom buttons stop at the ends', async () => {
  await open(await fixtures.lease(dir))
  await zoomTo('400%')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+=')
  await expect.poll(percent).toBe(800)
  await expect(button('Zoom in')).toBeDisabled()
  await expect(button('Zoom out')).toBeEnabled()
  await zoomTo('50%')
  await page.keyboard.press('Control+-')
  await page.keyboard.press('Control+-')
  await expect.poll(percent).toBe(10)
  await expect(button('Zoom out')).toBeDisabled()
  await expect(button('Zoom in')).toBeEnabled()
})
