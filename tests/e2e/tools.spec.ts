import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

// These use the real system clipboard.
let app: ElectronApplication
let page: Page
let dir: string
let complaints: string[]

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-tools-'))
  app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`], colorScheme: null })
  page = await app.firstWindow()
  complaints = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  page.on('pageerror', (error) => complaints.push(String(error)))
  await expect(page.getByRole('banner')).toBeVisible()
  const path = await fixtures.lease(dir)
  await app.evaluate(({ dialog, clipboard }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
    clipboard.clear()
  }, path)
  await page.keyboard.press('Control+o')
  await expect(sheet(1).locator('canvas')).toBeVisible()
  await expect(sheet(1).locator('.textLayer')).toContainText('Residential Lease Agreement')
})

test.afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

const sheet = (n: number) => page.locator(`[data-page="${n}"]`)
const button = (name: string) => page.getByRole('button', { name, exact: true })
const pages = () => page.getByRole('region', { name: 'Pages' })
const scrollTop = () => pages().evaluate((el) => el.scrollTop)
const selected = () => page.evaluate(() => String(getSelection()))
const selection = () => page.locator('[data-selection]')
const pageRect = () => sheet(1).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect)

// What is on the clipboard: the picture's size, and how dark its darkest and
// how light its lightest pixel are.
const picture = () =>
  app.evaluate(async ({ clipboard, nativeImage }) => {
    const item = (await clipboard.read()).find((each) => each.types.includes('image/png'))
    if (!item) return null
    const blob = (await item.getType('image/png')) as Blob
    const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
    const pixels = image.toBitmap()
    let darkest = 255
    let lightest = 0
    for (let i = 0; i < pixels.length; i += 4) {
      darkest = Math.min(darkest, pixels[i])
      lightest = Math.max(lightest, pixels[i])
    }
    return { ...image.getSize(), darkest, lightest }
  })

type Point = { x: number; y: number }
async function drag(from: Point, to: Point, release = true): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2)
  await page.mouse.move(to.x, to.y)
  if (release) await page.mouse.up()
}

test('selected text copies', async () => {
  await expect(button('Select')).toHaveAttribute('aria-pressed', 'true')
  const title = (await sheet(1).locator('.textLayer span', { hasText: 'Residential Lease Agreement' }).boundingBox())!
  const y = title.y + title.height / 2
  await drag({ x: title.x + 1, y }, { x: title.x + title.width - 1, y })
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Residential Lease')
})

test('the hand tool drags the page and selects nothing', async () => {
  await button('Hand').click()
  await expect(button('Hand')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('Select')).toHaveAttribute('aria-pressed', 'false')
  await expect(pages()).toHaveCSS('cursor', 'grab')
  const view = (await pages().boundingBox())!
  const x = view.x + view.width / 2
  const y = view.y + view.height / 2
  await drag({ x, y: y + 150 }, { x, y: y - 150 }, false)
  await expect(pages()).toHaveCSS('cursor', 'grabbing')
  await page.mouse.up()
  await expect.poll(scrollTop).toBe(300)
  expect(await selected()).toBe('')
  // Letting go ends it.
  await page.mouse.move(x, y + 100)
  expect(await scrollTop()).toBe(300)
  await drag({ x, y: y - 50 }, { x, y: y + 50 })
  await expect.poll(scrollTop).toBe(200)
  expect(complaints).toEqual([])
})

test('a snapshot drag copies that part of the page as a picture', async () => {
  await button('Copy as picture').click()
  await expect(pages()).toHaveCSS('cursor', 'crosshair')
  const paper = await pageRect()
  const title = (await sheet(1).locator('.textLayer span', { hasText: 'Residential Lease Agreement' }).boundingBox())!
  const from = { x: title.x - 10, y: title.y - 10 }

  // Too small to mean anything.
  await drag(from, { x: from.x + 2, y: from.y + 2 })
  await expect(selection()).toHaveCount(0)
  expect(await picture()).toBeNull()

  await drag(from, { x: from.x + 300, y: from.y + 100 }, false)
  await expect(selection()).toBeVisible()
  const shown = (await selection().boundingBox())!
  expect(shown.width).toBeCloseTo(300, 0)
  expect(shown.height).toBeCloseTo(100, 0)
  await page.mouse.up()
  await expect(selection()).toHaveCount(0)
  await expect(page.getByText('Picture copied')).toBeVisible()
  const copied = (await picture())!
  expect(copied.width / copied.height).toBeCloseTo(3, 1)
  expect(copied.width).toBeGreaterThanOrEqual(299)
  // The words are in it, on white paper.
  expect(copied.darkest).toBeLessThan(100)
  expect(copied.lightest).toBe(255)
  expect(await selected()).toBe('')

  // Past the edges of the page, backwards: it stops at them.
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await drag({ x: paper.left + 100, y: paper.top + 50 }, { x: paper.left - 8, y: paper.top - 8 })
  await expect.poll(picture).not.toBeNull()
  const corner = (await picture())!
  expect(corner.width / corner.height).toBeCloseTo(2, 1)
  expect(complaints).toEqual([])
})

test('escape gives up a snapshot drag', async () => {
  await page.keyboard.press('s')
  const paper = await pageRect()
  await drag({ x: paper.left + 20, y: paper.top + 20 }, { x: paper.left + 200, y: paper.top + 100 }, false)
  await expect(selection()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(selection()).toHaveCount(0)
  await page.mouse.up()
  expect(await picture()).toBeNull()
})

test('V, H and S choose the tool, but not while typing', async () => {
  const pressed = (name: string) => expect(button(name)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('h')
  await pressed('Hand')
  await page.keyboard.press('s')
  await pressed('Copy as picture')
  await page.keyboard.press('v')
  await pressed('Select')
  await page.keyboard.press('Control+h')
  await pressed('Select')
  const box = page.getByRole('textbox', { name: 'Page number' })
  await box.focus()
  await page.keyboard.press('h')
  await page.keyboard.press('s')
  await pressed('Select')
  await box.blur()
  // There is no picture of a page in reader view to drag or copy.
  await button('Reader view').click()
  for (const name of ['Select', 'Hand', 'Copy as picture']) await expect(button(name)).toBeDisabled()
  await page.keyboard.press('h')
  await button('Reader view').click()
  await pressed('Select')
})

test('the page will not put just anything on the clipboard', async () => {
  const send = (expression: string) => page.evaluate(`window.studio.copyImage(${expression})`)
  await expect(send(`'text'`)).rejects.toThrow('Invalid image')
  await expect(send(`new Uint8Array(0)`)).rejects.toThrow('Invalid image')
  await expect(send(`new Uint8Array([1, 2, 3])`)).rejects.toThrow('Invalid image')
  expect(await picture()).toBeNull()
})
