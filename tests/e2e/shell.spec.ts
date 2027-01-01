import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let app: ElectronApplication
let userData: string

// colorScheme: null stops Playwright forcing light, so the app's theme shows through.
const launch = () =>
  electron.launch({ args: ['.', `--user-data-dir=${userData}`], colorScheme: null })

test.beforeEach(async () => {
  // A private profile, so tests never touch the real settings.
  userData = mkdtempSync(join(tmpdir(), 'pdfstudio-e2e-'))
  app = await launch()
})

test.afterEach(async () => {
  await app.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 5 })
})

test('window is secure and titled', async () => {
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('PDF Studio')
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined')
  expect(await page.evaluate(() => typeof (window as any).studio)).toBe('object')
  const min = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getMinimumSize())
  expect(min).toEqual([1024, 700])
})

test('title bar is visible and draggable', async () => {
  const page = await app.firstWindow()
  const bar = page.getByRole('banner')
  await expect(bar).toHaveText('PDF Studio')
  expect(await bar.evaluate((el) => getComputedStyle(el).getPropertyValue('app-region'))).toBe('drag')
})

test('navigation, new windows and inline script are denied', async () => {
  const page = await app.firstWindow()
  await expect(page.getByRole('banner')).toBeVisible()
  const url = page.url()

  expect(await page.evaluate(() => window.open('https://example.com') === null)).toBe(true)

  await page.evaluate(() => {
    window.location.href = 'data:text/html,<title>gone</title>'
  })
  await page.waitForTimeout(500)
  expect(page.url()).toBe(url)
  expect(app.windows()).toHaveLength(1)

  const inlineRan = await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.inlineRan = true'
    document.head.append(script)
    return (window as any).inlineRan === true
  })
  expect(inlineRan).toBe(false)
})

test('reload works, and the page policy and permissions are locked down', async () => {
  const page = await app.firstWindow()
  await expect(page.getByRole('banner')).toBeVisible()

  await page.evaluate(() => {
    ;(window as any).beforeReload = true
  })
  await Promise.all([
    page.waitForEvent('load', { timeout: 5000 }),
    page.evaluate(() => window.location.reload())
  ])
  expect(await page.evaluate(() => (window as any).beforeReload)).toBeUndefined()

  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(csp).toContain("default-src 'self'")
  // Radix injects style tags; scripts stay under default-src.
  expect(csp).toContain("style-src 'self' 'unsafe-inline'")
  expect(csp).not.toContain('script-src')
  expect(csp).toContain("base-uri 'none'")
  expect(csp).toContain("form-action 'none'")

  expect(await page.evaluate(() => Notification.requestPermission())).toBe('denied')
  expect(
    await page.evaluate(async () => (await navigator.permissions.query({ name: 'notifications' })).state)
  ).toBe('denied')
})

test('appearance is applied, saved and restored', async () => {
  const chosen = { mode: 'dark', accent: 'teal', density: 'compact', background: 'dots' } as const
  let page = await app.firstWindow()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'coral')

  await page.evaluate((a) => window.studio.setAppearance(a), chosen)
  expect(await page.evaluate(() => window.studio.getAppearance())).toEqual(chosen)
  expect(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  const rejected = await page.evaluate(() =>
    window.studio.setAppearance({ mode: 'sepia' } as any).then(
      () => false,
      () => true
    )
  )
  expect(rejected).toBe(true)
  expect(JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8'))).toEqual(chosen)

  await app.close()
  app = await launch()
  page = await app.firstWindow()
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(html).toHaveAttribute('data-accent', 'teal')
  await expect(html).toHaveAttribute('data-density', 'compact')
  await expect(html).toHaveAttribute('data-bg', 'dots')
  await expect(page.getByRole('banner')).toHaveCSS('background-color', 'rgb(41, 40, 38)')
})

test('a corrupt settings file still starts with the defaults', async () => {
  await app.close()
  writeFileSync(join(userData, 'settings.json'), '{not json')
  app = await launch()
  const page = await app.firstWindow()
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'coral')
})
