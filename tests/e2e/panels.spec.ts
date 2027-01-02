import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

let app: ElectronApplication
let page: Page
let dir: string
let complaints: string[]

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-panels-'))
  app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`], colorScheme: null })
  page = await app.firstWindow()
  complaints = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  page.on('pageerror', (error) => complaints.push(String(error)))
  await expect(page.getByRole('banner')).toBeVisible()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 800))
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
  await expect(page.getByRole('tab', { name: basename(path) })).toHaveAttribute('aria-selected', 'true')
  await expect(sheet(1).locator('canvas')).toBeVisible()
}

const side = () => page.getByRole('complementary', { name: 'Side panel' })
const panelTab = (name: string) => side().getByRole('tab', { name, exact: true })
const sheet = (n: number) => page.locator(`[data-page="${n}"]`)
const thumb = (n: number) => side().getByRole('button', { name: `Page ${n}`, exact: true })
const pageBox = () => page.getByRole('textbox', { name: 'Page number' })
const mark = (name: string) => side().getByRole('treeitem', { name })
const picture = (canvas: ReturnType<Page['locator']>) =>
  canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
// A canvas that has been drawn on has dark pixels somewhere.
const inked = (canvas: ReturnType<Page['locator']>) =>
  canvas.evaluate((el) => {
    const { width, height } = el as HTMLCanvasElement
    // Replaced by a newer drawing since it was found: it is looked for again.
    if (!width) return false
    const data = (el as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height).data
    for (let i = 0; i < data.length; i += 4) if (data[i] < 128 && data[i + 3] > 0) return true
    return false
  })

test('thumbnails show every page and go to the one chosen, by mouse or keyboard', async () => {
  await open(await fixtures.lease(dir))
  await expect(panelTab('Pages')).toHaveAttribute('aria-selected', 'true')
  await expect(side().getByRole('button', { name: /^Page \d+$/ })).toHaveCount(6)
  await expect(thumb(1).locator('canvas')).toBeVisible()
  await expect(thumb(1)).toHaveAttribute('aria-current', 'page')
  await thumb(3).click()
  await expect(pageBox()).toHaveValue('3')
  await expect(thumb(3)).toHaveAttribute('aria-current', 'page')
  await expect(sheet(3)).toBeInViewport()

  await page.keyboard.press('ArrowDown')
  await expect(thumb(4)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(pageBox()).toHaveValue('4')
  await page.keyboard.press('End')
  await expect(thumb(6)).toBeFocused()
  await page.keyboard.press('Home')
  await page.keyboard.press('Space')
  await expect(pageBox()).toHaveValue('1')
  expect(complaints).toEqual([])
})

test('only thumbnails near the view are drawn, and they follow the page', async () => {
  await open(await fixtures.long(dir))
  await expect(thumb(1).locator('canvas')).toBeVisible()
  const drawn = () => side().locator('canvas').count()
  expect(await drawn()).toBeLessThan(16)
  await pageBox().fill('900')
  await pageBox().press('Enter')
  await expect(thumb(900)).toBeInViewport()
  await expect(thumb(900).locator('canvas')).toBeVisible()
  await expect(thumb(1).locator('canvas')).toHaveCount(0)
  expect(await drawn()).toBeLessThan(16)
  expect(complaints).toEqual([])
})

test('a page and its thumbnail coming and going do not spoil each other', async () => {
  await open(await fixtures.lease(dir))
  for (let i = 0; i < 8; i++) {
    await panelTab('Bookmarks').click()
    await panelTab('Pages').click()
    // Not waited for: the drawing is cut off by the next change.
    await page.keyboard.press(i % 2 ? 'Control+-' : 'Control+=')
    await page.getByRole('button', { name: 'Rotate' }).click()
  }
  await thumb(6).click()
  await thumb(1).click()
  for (const canvas of [sheet(1).locator('canvas'), thumb(1).locator('canvas')]) {
    await expect.poll(() => inked(canvas)).toBe(true)
  }
  await expect(page.getByText("This page couldn't be shown.")).toHaveCount(0)
  expect(complaints).toEqual([])
})

test('a bookmark jumps to its page', async () => {
  await open(await fixtures.lease(dir))
  await panelTab('Bookmarks').click()
  await expect(side().getByRole('treeitem')).toHaveCount(6)
  await mark('Ending the lease').click()
  await expect(pageBox()).toHaveValue('5')
  await page.keyboard.press('ArrowUp')
  await expect(mark('Landlord obligations')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(pageBox()).toHaveValue('4')
  expect(complaints).toEqual([])
})

test('bookmarks follow the link rules, and groups open and close', async () => {
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (url: string) => void opened.push(url)
  })
  const opened = () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)
  await open(await fixtures.hostile(dir))
  await panelTab('Bookmarks').click()

  const group = mark('Closed group')
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  await expect(mark('Third schedule')).toHaveCount(0)
  // A heading with nowhere to go opens and closes where it is clicked.
  await group.click()
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Enter')
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  await group.focus()
  await page.keyboard.press('ArrowRight')
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(mark('Third schedule')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(pageBox()).toHaveValue('3')
  await page.keyboard.press('ArrowLeft')
  await expect(group).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(mark('Third schedule')).toHaveCount(0)

  for (const name of ['Local program', 'Script']) {
    await expect(mark(name)).toHaveAttribute('aria-disabled', 'true')
    await mark(name).click({ force: true })
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await mark('Web terms').click()
  const dialog = page.getByRole('dialog', { name: 'Open this link?' })
  await expect(dialog).toContainText('https://example.com/terms')
  expect(await opened()).toEqual([])
  await dialog.getByRole('button', { name: 'Open link' }).click()
  await expect.poll(opened).toEqual(['https://example.com/terms'])
})

test('a layer can be hidden and shown, and the page is redrawn', async () => {
  await open(await fixtures.lease(dir))
  const main = sheet(1).locator('canvas')
  const small = thumb(1).locator('canvas')
  await expect(small).toBeVisible()
  const before = await picture(main)
  const smallBefore = await picture(small)
  await panelTab('Layers').click()
  const stamp = side().getByRole('checkbox', { name: 'Draft stamp' })
  await expect(side().getByRole('checkbox')).toHaveCount(2)
  await expect(stamp).toBeChecked()
  await stamp.click()
  await expect(stamp).not.toBeChecked()
  await expect.poll(() => picture(main)).not.toBe(before)
  await panelTab('Pages').click()
  await expect.poll(() => picture(small)).not.toBe(smallBefore)
  // Still hidden on returning, and back as it was when shown.
  await panelTab('Layers').click()
  await expect(stamp).not.toBeChecked()
  await stamp.focus()
  await page.keyboard.press('Space')
  await expect.poll(() => picture(main)).toBe(before)
  expect(complaints).toEqual([])
})

test('an attachment is listed and saved only where the user says', async () => {
  await app.evaluate(({ dialog }) => {
    const asked: string[] = []
    Object.assign(globalThis, { asked, answer: '' })
    dialog.showSaveDialog = (async (_window: unknown, options: { defaultPath: string }) => {
      asked.push(options.defaultPath)
      const filePath = (globalThis as unknown as { answer: string }).answer
      return { canceled: !filePath, filePath }
    }) as typeof dialog.showSaveDialog
  })
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)

  await open(await fixtures.lease(dir))
  await panelTab('Attachments').click()
  await expect(side().getByRole('listitem')).toHaveCount(1)
  await expect(side().getByRole('listitem')).toContainText('inventory.txt')
  const save = side().getByRole('button', { name: 'Save inventory.txt' })
  const files = readdirSync(dir)
  await save.click()
  await expect.poll(asked).toHaveLength(1)
  await expect(save).toBeEnabled()
  expect(readdirSync(dir)).toEqual(files)

  const target = join(dir, 'kept.txt')
  const answer = (path: string) =>
    app.evaluate((_electron, chosen) => void Object.assign(globalThis, { answer: chosen }), path)
  // A file already there is replaced; the dialog is what asks about that.
  writeFileSync(target, 'an older, longer file that was here before this one')
  await answer(target)
  await save.click()
  await expect(page.getByText('Saved kept.txt', { exact: true })).toBeVisible()
  expect(readFileSync(target, 'utf8')).toBe('Inventory: two keys, one meter card.\n')
  // Windows is told it came from elsewhere, and nothing else is left behind.
  expect(readFileSync(`${target}:Zone.Identifier`, 'utf8')).toBe('[ZoneTransfer]\r\nZoneId=3\r\n')
  expect(readdirSync(dir).sort()).toEqual([...files, 'kept.txt'].sort())

  await answer(join(dir, 'no such folder', 'lost.txt'))
  await save.click()
  await expect(page.getByText("lost.txt couldn't be saved.", { exact: true })).toBeVisible()

  await app.evaluate(() => void Object.assign(globalThis, { answer: '' }))
  await open(await fixtures.hostile(dir))
  await panelTab('Attachments').click()
  // What is shown is the name that will be suggested, ending and all.
  await expect(side().getByRole('listitem').filter({ hasText: 'invoice' })).toContainText('invoice.pdf .exe')
  await side().getByRole('button', { name: /^Save .*CON\.exe$/ }).click()
  await expect.poll(async () => basename((await asked()).at(-1)!)).toBe('_CON.exe')
})

test('a file with no bookmarks, layers or attachments says so', async () => {
  await open(await fixtures.scanned(dir))
  for (const [tab, sentence] of [
    ['Bookmarks', 'This file has no bookmarks.'],
    ['Layers', 'This file has no layers.'],
    ['Attachments', 'This file has no attachments.']
  ]) {
    await panelTab(tab).click()
    await expect(side().getByText(sentence)).toBeVisible()
  }
  expect(complaints).toEqual([])
})
