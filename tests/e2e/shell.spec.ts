import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test'

let app: ElectronApplication

test.beforeEach(async () => {
  app = await electron.launch({ args: ['.'] })
})

test.afterEach(async () => {
  await app.close()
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
