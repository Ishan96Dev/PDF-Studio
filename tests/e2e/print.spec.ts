import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { PDFDocument } from '@cantoo/pdf-lib'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

let app: ElectronApplication
let page: Page
let dir: string
let complaints: string[]

// Nothing here may reach a printer or a dialog that waits for a person. Every
// window made after this has its print() swapped: the same hidden window makes a
// PDF of what it would have sent, unless a test asks for another ending.
type Mode = 'pdf' | 'cancel' | 'fail' | 'wait'

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-print-'))
  app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`], colorScheme: null })
  page = await app.firstWindow()
  complaints = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  page.on('pageerror', (error) => complaints.push(String(error)))
  await expect(page.getByRole('banner')).toBeVisible()
  await app.evaluate(({ app, BrowserWindow }, folder) => {
    BrowserWindow.getAllWindows()[0].setSize(1280, 800)
    const fs = process.getBuiltinModule('node:fs')
    const path = process.getBuiltinModule('node:path')
    const state = { mode: 'pdf', jobs: [] as unknown[] }
    ;(globalThis as any).printing = state
    app.on('web-contents-created', (_event, contents) => {
      contents.print = (options, callback) => {
        // The system dialog, still open.
        if (state.mode === 'wait') return
        if (state.mode === 'cancel') return callback!(false, 'Print job canceled')
        if (state.mode === 'fail') return callback!(false, 'Invalid printer settings')
        void contents.printToPDF({ preferCSSPageSize: true, printBackground: true }).then((pdf) => {
          const n = state.jobs.length + 1
          fs.writeFileSync(path.join(folder, `job-${n}.pdf`), pdf)
          const source = path.dirname(new URL(contents.getURL()).pathname.slice(1))
          fs.copyFileSync(path.join(decodeURIComponent(source), '1.jpg'), path.join(folder, `job-${n}.jpg`))
          const preferences = (contents as any).getLastWebPreferences()
          state.jobs.push({ options, preferences, url: contents.getURL() })
          callback!(true, '')
        })
      }
    })
  }, dir)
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
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
}

const dialog = () => page.getByRole('dialog', { name: 'Print' })
const pages = () => dialog().getByRole('textbox', { name: 'Pages' })
const printButton = () => dialog().getByRole('button', { name: 'Print', exact: true })
const setMode = (mode: Mode) => app.evaluate((_, m) => void ((globalThis as any).printing.mode = m), mode)
const jobs = () => app.evaluate(() => (globalThis as any).printing.jobs as any[])
const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
const leftovers = () => {
  const folder = join(dir, 'profile', 'print')
  return existsSync(folder) ? readdirSync(folder) : []
}

async function cleared(): Promise<void> {
  await expect.poll(windows).toBe(1)
  await expect.poll(leftovers).toEqual([])
}

// Sends the chosen range and resolves when the dialog has gone.
async function print(range = ''): Promise<void> {
  await page.keyboard.press('Control+p')
  await pages().fill(range)
  await printButton().click()
  await expect(dialog()).toBeHidden({ timeout: 30_000 })
}

async function sizes(job: number): Promise<number[][]> {
  const pdf = await PDFDocument.load(readFileSync(join(dir, `job-${job}.pdf`)))
  return pdf.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])
}

test('prints the lease as 6 pages of its own size, from a locked down window that is then gone', async () => {
  await open(await fixtures.lease(dir))
  await page.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(dialog()).toBeVisible()
  await expect(dialog()).toContainText('Leave empty for all 6 pages.')
  await printButton().click()
  await expect(dialog()).toBeHidden({ timeout: 30_000 })

  expect(await sizes(1)).toEqual(Array(6).fill([595, 842]))
  const [job] = await jobs()
  expect(job.options).toMatchObject({ silent: false })
  expect(job.preferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false })
  expect(job.url).toMatch(/^file:.*\/print\/job-[^/]+\/print\.html$/)
  expect(job.options).toMatchObject({ pageSize: 'A4', landscape: false })
  // 200 dpi.
  const jpg = readFileSync(join(dir, 'job-1.jpg'))
  const frame = jpg.indexOf(Buffer.from([0xff, 0xc0]))
  expect([jpg.readUInt16BE(frame + 7), jpg.readUInt16BE(frame + 5)]).toEqual([1652, 2338])
  if (process.env.PRINT_SHOTS) copyFileSync(join(dir, 'job-1.pdf'), join(process.env.PRINT_SHOTS, 'lease.pdf'))
  await cleared()
  expect(complaints).toEqual([])
})

test('prints the pages asked for, turned as on screen, and refuses a bad range', async () => {
  await open(await fixtures.lease(dir))
  await page.getByRole('button', { name: 'Rotate' }).click()
  await page.keyboard.press('Control+p')
  await pages().fill('3-1')
  await expect(dialog().getByRole('alert')).toContainText('from 1 to 6')
  await expect(printButton()).toBeDisabled()
  await pages().press('Enter')
  expect(await jobs()).toHaveLength(0)
  await pages().fill('1-3,5')
  await printButton().click()
  await expect(dialog()).toBeHidden({ timeout: 30_000 })
  expect(await sizes(1)).toEqual(Array(4).fill([842, 595]))
  expect((await jobs())[0].options).toMatchObject({ pageSize: 'A4', landscape: true })
  await cleared()
  expect(complaints).toEqual([])
})

test('night paper does not change the print, and a hidden layer stays hidden', async () => {
  await open(await fixtures.lease(dir))
  await print('1')
  await page.getByRole('button', { name: 'Night paper' }).click()
  await print('1')
  const side = page.getByRole('complementary', { name: 'Side panel' })
  await side.getByRole('tab', { name: 'Layers' }).click()
  await side.getByRole('checkbox', { name: 'Draft stamp' }).click()
  await print('1')
  await side.getByRole('checkbox', { name: 'Draft stamp' }).click()
  await print('1')

  const picture = (job: number) => readFileSync(join(dir, `job-${job}.jpg`))
  expect(picture(2).equals(picture(1))).toBe(true)
  expect(picture(3).equals(picture(1))).toBe(false)
  expect(picture(4).equals(picture(1))).toBe(true)
  if (process.env.PRINT_SHOTS) copyFileSync(join(dir, 'job-3.pdf'), join(process.env.PRINT_SHOTS, 'hidden-layer.pdf'))
  await cleared()
  expect(complaints).toEqual([])
})

test('opens from the command palette, and only with a document', async () => {
  await page.keyboard.press('Control+p')
  await expect(dialog()).toBeHidden()
  await open(await fixtures.lease(dir))
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Print')
  await page.keyboard.press('Enter')
  await expect(dialog()).toBeVisible()
  await expect(pages()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog()).toBeHidden()
})

test('Cancel stops a 1,000-page print part way', async () => {
  await open(await fixtures.long(dir))
  await page.keyboard.press('Control+p')
  await printButton().click()
  await expect(dialog().getByRole('progressbar', { name: /Preparing page \d+ of 1000/ })).toBeVisible()
  await expect(printButton()).toBeDisabled()
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog()).toBeHidden()
  // Free for another at once.
  await print('2')
  expect(await jobs()).toHaveLength(1)
  expect(await sizes(1)).toHaveLength(1)
  await cleared()
  expect(complaints).toEqual([])
})

test('cancelling in the system dialog, or a failure there, leaves nothing behind', async () => {
  await open(await fixtures.lease(dir))
  await setMode('cancel')
  await print('1')
  await cleared()

  await setMode('fail')
  await page.keyboard.press('Control+p')
  await printButton().click()
  await expect(dialog().getByRole('alert')).toHaveText("The pages couldn't be printed.", { timeout: 30_000 })
  await expect(printButton()).toBeEnabled()
  await cleared()
})

test('after hand-off it says so, refuses another job at once, and quitting leaves no files', async () => {
  await open(await fixtures.lease(dir))
  await setMode('wait')
  await page.keyboard.press('Control+p')
  await printButton().click()
  await expect(dialog()).toContainText('Printing continues in the Windows print dialog.')
  await expect(dialog().getByRole('button', { name: 'Cancel' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog()).toBeHidden()
  await page.keyboard.press('Control+p')
  await printButton().click()
  await expect(dialog().getByRole('alert')).toContainText('already being printed')
  await expect(dialog().getByRole('progressbar')).toHaveCount(0)
  expect(leftovers()).toHaveLength(1)
  await app.close()
  expect(leftovers()).toEqual([])
})
