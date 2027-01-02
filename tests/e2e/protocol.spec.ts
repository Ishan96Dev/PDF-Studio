import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

const assets = join(__dirname, '../../out/renderer/assets')

let app: ElectronApplication
let page: Page
let dir: string
let complaints: string[]

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-protocol-'))
  app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`] })
  page = await app.firstWindow()
  complaints = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  await expect(page.getByRole('banner')).toBeVisible()
})

test.afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

const policyOf = (url: string) =>
  page.evaluate(async (u) => (await fetch(u)).headers.get('content-security-policy'), url)

test('the page and the PDF worker are served with a policy from app://studio', async () => {
  expect(page.url()).toBe('app://studio/index.html')
  expect(await policyOf(page.url())).toContain("default-src 'self'")
  const worker = readdirSync(assets).find((file) => file.startsWith('pdf.worker'))!
  const policy = await policyOf(`app://studio/assets/${worker}`)
  expect(policy).toContain("default-src 'self'")
  expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval'")
})

test('nothing outside the renderer folder is served', async () => {
  const statuses = await page.evaluate(async () => {
    const tries = ['..%2fmain%2findex.js', '..%5cmain%5cindex.js', '%2e%2e%2fmain%2findex.js', 'C%3a%5cWindows%5cwin.ini']
    return Promise.all(tries.map(async (path) => (await fetch(`app://studio/${path}`)).status))
  })
  expect(statuses).toEqual([404, 404, 404, 404])
  // Another host is another origin, which the policy refuses.
  expect(await page.evaluate(() => fetch('app://other/index.html').then(() => 'read', () => 'refused'))).toBe('refused')
})

test('an image that needs WebAssembly is decoded under the worker policy', async () => {
  const path = await fixtures.jbig2(dir)
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, path)
  await page.keyboard.press('Control+o')
  const canvas = page.locator('[data-page="1"] canvas')
  await expect(canvas).toBeVisible()
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => [
        ...el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data
      ])
    )
    .toEqual([0, 0, 0, 255])
  expect(complaints).toEqual([])
})
