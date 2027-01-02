// The keyboard on the pages: scrolling, select all and copy.
import { test, expect } from '@playwright/test'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

const region = () => studio.page.getByRole('region', { name: 'Pages' })
const top = () => region().evaluate((el) => el.scrollTop)
const clipboard = () => studio.app.evaluate(({ clipboard }) => clipboard.readText())

test('the keys scroll the pages after opening, switching tabs and from the toolbar, in both views', async () => {
  const { page, dir } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  await expect(region()).toBeFocused()
  await page.keyboard.press('PageDown')
  await expect.poll(top).toBeGreaterThan(100)

  await openFiles(studio, await fixtures.lease(dir, 'second.pdf'))
  await expect(page.getByRole('tab', { name: 'second.pdf' })).toHaveAttribute('aria-selected', 'true')
  await expect(region()).toBeFocused()
  await page.getByRole('tab', { name: 'sample-lease.pdf' }).click()
  await expect(region()).toBeFocused()

  // Nothing focused, and a toolbar button focused.
  for (const focus of [() => (document.activeElement as HTMLElement).blur(), () => document.querySelector<HTMLElement>('[aria-label="Rulers"]')!.focus()]) {
    await region().evaluate((el) => (el.scrollTop = 0))
    await page.evaluate(focus)
    await page.keyboard.press('End')
    await expect.poll(top).toBeGreaterThan(1000)
  }

  await page.getByRole('button', { name: 'Reader view' }).click()
  // Until the text is in there is nothing to scroll.
  await expect(region()).toContainText('Marigold')
  await region().evaluate((el) => (el.scrollTop = 0))
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('ArrowDown')
  await expect.poll(top).toBeGreaterThan(0)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press(' ')
  await expect.poll(top).toBeGreaterThan(100)
})

test('Ctrl+A and Ctrl+C copy every page and none of the interface', async () => {
  const { page, dir } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  await expect(page.locator('[data-page="6"]')).toHaveCount(0)
  for (const view of ['pages', 'reader']) {
    await studio.app.evaluate(({ clipboard }) => clipboard.writeText(''))
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Control+c')
    await expect.poll(clipboard, { message: view }).toContain('Both parties confirm')
    const text = await clipboard()
    expect(text).toContain('Parties and premises')
    expect(text).not.toContain('Welcome')
    expect(text).not.toContain('Rulers')
    if (view === 'pages') await page.getByRole('button', { name: 'Reader view' }).click()
  }
})

test('a selection across pages that have scrolled away is copied whole', async () => {
  const { page, dir } = studio
  await openFiles(studio, await fixtures.lease(dir))
  const first = page.locator('[data-page="1"] .textLayer span', { hasText: 'Term' }).or(
    page.locator('[data-page="1"] .textLayer span', { hasText: 'Parties and premises' })
  )
  await expect(first.first()).toBeVisible()
  // Starts on page 1, then is stretched to page 5 as a drag would.
  await page.evaluate(() => {
    const span = [...document.querySelectorAll('[data-page="1"] .textLayer span')].find((s) => s.textContent?.includes('Parties and'))!
    window.getSelection()!.setBaseAndExtent(span.firstChild!, 0, span.firstChild!, 7)
  })
  await page.getByRole('button', { name: 'Page 5', exact: true }).or(page.locator('body')).first().waitFor()
  await region().evaluate((el) => (el.scrollTop = el.scrollHeight * 0.7))
  await expect(page.locator('[data-page="5"] .textLayer span').first()).toBeAttached()
  // Still there, though far from view.
  await expect(page.locator('[data-page="1"]')).toHaveCount(1)
  await page.evaluate(() => {
    const span = [...document.querySelectorAll('[data-page="5"] .textLayer span')].find((s) => s.textContent?.includes('Either side'))!
    const selection = window.getSelection()!
    selection.extend(span.firstChild!, 'Either side'.length)
  })
  await studio.app.evaluate(({ clipboard }) => clipboard.writeText(''))
  await page.keyboard.press('Control+c')
  await expect.poll(clipboard).toContain('Either side')
  const text = await clipboard()
  expect(text).toMatch(/^1\. Parties and premises/)
  // The pages between, which are not in the document.
  expect(text).toContain('The term is twelve months')
  expect(text).toContain('Tenant obligations')
  expect(text.endsWith('Either side')).toBe(true)
})
