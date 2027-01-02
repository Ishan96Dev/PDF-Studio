// Nothing already seen is shown blank again, not even for a frame.
import { expect, test, type Page } from '@playwright/test'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio
test.beforeAll(async () => (studio = await launchStudio()))
test.afterAll(async () => closeStudio(studio))

// Does something, and counts the frames in which a page or thumbnail on show had
// no picture.
async function blankFrames(page: Page, act: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const seen = { blank: 0, on: true }
    Object.assign(window, { seen })
    const inView = (element: Element, within: Element | null): boolean => {
      const a = element.getBoundingClientRect()
      const b = within?.getBoundingClientRect()
      return !!b && a.bottom > b.top && a.top < b.bottom
    }
    const tick = (): void => {
      if (!seen.on) return
      const pages = document.querySelector('[role="region"][aria-label="Pages"]')
      const shown = [
        ...[...document.querySelectorAll('[data-page]')].filter((p) => inView(p, pages)),
        ...[...document.querySelectorAll('[data-thumb]')].filter((t) => inView(t, t.closest('ol')))
      ]
      if (shown.some((s) => !s.querySelector('canvas')?.width)) seen.blank++
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await act()
  await page.waitForTimeout(800)
  return page.evaluate(() => {
    const { seen } = window as unknown as { seen: { blank: number; on: boolean } }
    seen.on = false
    return seen.blank
  })
}

test('switching tabs, tasks and panels shows no blank paper', async () => {
  const { page, dir } = studio
  const tab = (name: string) => page.getByRole('tab', { name })
  await openFiles(studio, await fixtures.long(dir))
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  await openFiles(studio, await fixtures.lease(dir))
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  await page.waitForTimeout(800)

  expect(await blankFrames(page, () => tab('long.pdf').click()), 'tab').toBe(0)
  expect(await blankFrames(page, () => tab('lease.pdf').click()), 'tab back').toBe(0)
  expect(await blankFrames(page, () => page.keyboard.press('Control+=')), 'zoom').toBe(0)
  const side = page.getByRole('button', { name: 'Side panel' })
  await side.click()
  await page.waitForTimeout(500)
  expect(await blankFrames(page, () => side.click()), 'panel').toBe(0)
  const tasks = page.getByRole('navigation', { name: 'Tasks' }).getByRole('button')
  await tasks.filter({ hasText: 'Compare' }).click()
  expect(await blankFrames(page, () => tasks.filter({ hasText: 'Read' }).click()), 'task').toBe(0)
})
