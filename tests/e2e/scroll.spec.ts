// The window never scrolls: each screen has at most its own scrolling area.
import { expect, test, type Page } from '@playwright/test'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio
test.beforeAll(async () => (studio = await launchStudio()))
test.afterAll(async () => closeStudio(studio))

// How far the window has moved, or could, after everything that might move it.
async function windowScroll(page: Page): Promise<number[]> {
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 4000)
  await page.keyboard.press('End')
  await page.waitForTimeout(200)
  return page.evaluate(() => {
    // The last thing in the window, asked to show itself.
    document.body.lastElementChild?.scrollIntoView()
    const root = document.scrollingElement!
    return [root.scrollTop, document.body.scrollTop, document.querySelector('.app')!.scrollTop]
  })
}

test('Home does not scroll the window, and needs no scroll at full size', async () => {
  const { app, page } = studio
  expect(await windowScroll(page)).toEqual([0, 0, 0])
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 1040))
  await page.waitForTimeout(500)
  // Only where the screen is large enough to give the window that size.
  if ((await page.evaluate(() => window.innerHeight)) >= 1000) {
    const over = await page.locator('main.canvas').evaluate((main) => main.scrollHeight - main.clientHeight)
    expect(over).toBeLessThanOrEqual(0)
  }
})

test('no task view scrolls the window', async () => {
  const { page, dir } = studio
  await openFiles(studio, await fixtures.long(dir))
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  const tasks = page.getByRole('navigation', { name: 'Tasks' }).getByRole('button')
  for (let i = 0; i < (await tasks.count()); i++) {
    await tasks.nth(i).click()
    expect(await windowScroll(page), await tasks.nth(i).innerText()).toEqual([0, 0, 0])
  }
})

// A scrolling area inside another that also scrolls shows two bars side by side.
const nested = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const scrolls = (e: Element): boolean =>
      /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1
    const found: string[] = []
    for (const inner of document.querySelectorAll('body *')) {
      // A text box scrolls its own words; that is not a second page scrollbar.
      if (inner.matches('textarea') || !scrolls(inner)) continue
      for (let outer = inner.parentElement; outer; outer = outer.parentElement) {
        if (scrolls(outer)) found.push(`${inner.className} inside ${outer.className}`)
      }
    }
    return found
  })

test('no scrolling area sits inside another, at the smallest window', async () => {
  const { app, page } = studio
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
  const tasks = page.getByRole('navigation', { name: 'Tasks' }).getByRole('button')
  for (let i = 0; i < (await tasks.count()); i++) {
    await tasks.nth(i).click()
    await page.waitForTimeout(300)
    expect(await nested(page), await tasks.nth(i).innerText()).toEqual([])
  }
  await tasks.first().click()
  await page.getByRole('button', { name: 'Appearance' }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await nested(page), 'Appearance dialog').toEqual([])
  await page.keyboard.press('Escape')
})
