// Home and the workspace at the smallest and a large window, in both themes and at
// 100%, 150% and 200% display scaling. The pictures are left in
// test-results/layout to be looked at.
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'

const SIZES = [
  { width: 1024, height: 700 },
  { width: 1600, height: 900 }
]
const shots = join(__dirname, '../../test-results/layout')

async function resize(app: ElectronApplication, page: Page, width: number, height: number): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height),
    { width, height }
  )
  // Rounding at a fractional scale may leave a pixel either way.
  await expect
    .poll(() => page.evaluate((w) => Math.abs(window.innerWidth - w) <= 2, width), { message: `width ${width}` })
    .toBe(true)
  // Panels and page scale follow.
  await page.waitForTimeout(400)
}

// What is wrong with the layout, in words.
const faults = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = []
    const name = (el: Element): string => el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName
    for (const el of [document.scrollingElement!, ...document.querySelectorAll('main, footer, header, nav, aside, [role="toolbar"], [aria-label="Pages"]')]) {
      // The page view scrolls sideways on purpose when zoomed in, but this one is at fit width.
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') {
        out.push(`${el.tagName} ${name(el)} scrolls sideways by ${el.scrollWidth - el.clientWidth}`)
      }
    }
    // A pixel too many is enough for a scrollbar.
    const pages = document.querySelector<HTMLElement>('[aria-label="Pages"]')
    if (pages && pages.offsetHeight > pages.clientHeight) {
      out.push(`the page view has a sideways scrollbar at fit width: ${pages.scrollWidth} in ${pages.clientWidth}`)
    }
    if (document.scrollingElement!.scrollWidth > window.innerWidth) out.push('the window scrolls sideways')
    const bars = '.title-bar button, [role="toolbar"] button, footer button, footer input, [role="tablist"] [role="tab"], aside button, main button'
    for (const button of document.querySelectorAll<HTMLElement>(bars)) {
      const box = button.getBoundingClientRect()
      if (!box.width || !box.height) continue
      // The home page scrolls down; only its width counts.
      const scrolls = button.closest('main.canvas, [role="tabpanel"]')
      if (box.left < 0 || box.right > window.innerWidth + 0.5 || (!scrolls && (box.top < 0 || box.bottom > window.innerHeight + 0.5))) {
        out.push(`${name(button)} is outside the window`)
        continue
      }
      if (scrolls) continue
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      if (top !== button && !button.contains(top)) out.push(`${name(button)} is covered`)
    }
    return out
  })

for (const scale of [1, 1.5, 2]) {
  test(`Home and the workspace fit their window at ${scale * 100}%`, async () => {
    test.setTimeout(120000)
    const dir = mkdtempSync(join(tmpdir(), 'pdfstudio-layout-'))
    const app = await electron.launch({
      args: ['.', `--user-data-dir=${join(dir, 'profile')}`, `--force-device-scale-factor=${scale}`],
      colorScheme: null
    })
    try {
      const page = await app.firstWindow()
      await expect(page.getByRole('banner')).toBeVisible()
      expect(await page.evaluate(() => window.devicePixelRatio)).toBeCloseTo(scale)
      const documents = [await fixtures.lease(dir), await fixtures.scanned(dir, 'Scanned receipt with a rather long file name 2027.pdf')]
      await app.evaluate(({ dialog }, chosen) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: chosen })) as typeof dialog.showOpenDialog
      }, documents)

      const check = async (screen: string): Promise<void> => {
        for (const mode of ['light', 'dark'] as const) {
          await page.evaluate((m) => window.studio.setAppearance({ mode: m, accent: 'coral', density: 'comfortable', background: 'plain' }), mode)
          await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
          for (const { width, height } of SIZES) {
            await resize(app, page, width, height)
            const at = `${screen}-${width}x${height}-${mode}-${scale * 100}`
            await page.mouse.move(0, height / 2)
            await page.screenshot({ path: join(shots, `${at}.png`) })
            expect.soft(await faults(page), at).toEqual([])
          }
        }
      }

      await check('home-empty')
      await page.getByRole('button', { name: 'Open PDF' }).click()
      // The last to load takes the view: wait for both before choosing.
      await expect(page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab')).toHaveCount(2)
      await expect(page.getByRole('tab', { name: /Scanned/ })).toHaveAttribute('aria-selected', 'true')
      await page.getByRole('tab', { name: /sample-lease/ }).click()
      await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
      await check('workspace')
      // One page, and so a different path to the same fit.
      await page.getByRole('tab', { name: /Scanned/ }).click()
      await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
      await check('scanned')

      // Both panels, which a small window keeps closed until asked.
      await resize(app, page, 1024, 700)
      for (const name of ['Side panel', 'Options']) {
        const button = page.getByRole('button', { name, exact: true })
        if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
      }
      await page.waitForTimeout(400)
      await page.screenshot({ path: join(shots, `panels-1024x700-dark-${scale * 100}.png`) })
      expect.soft(await faults(page), 'panels').toEqual([])

      await page.getByRole('button', { name: 'Home' }).click()
      await expect(page.getByRole('list', { name: 'Recent files' })).toBeVisible()
      await check('home')
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    }
  })
}
