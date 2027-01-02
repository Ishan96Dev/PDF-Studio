// The rail, job cards, overlay and Ask button, with stand-in features.
import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

const shots = join(__dirname, '../../test-results/layout')

// A place on the page in PDF points, which the stand-in overlay marks.
const MARK = { x: 64, y: 760, w: 100, h: 40 }

async function register(): Promise<void> {
  await studio.page.evaluate((mark) => {
    const { registerTask, registerJob, registerAsk, clearTasks, createElement: h } = (window as any).studioTest
    // The real tasks make way for the stand-ins.
    clearTasks()
    const Panel = () => h('p', null, 'A panel')
    const Overlay = (props: any) =>
      h('div', {
        'data-mark': props.page,
        style: { position: 'absolute', ...props.toViewRect(mark) },
        'data-back': JSON.stringify(props.toPdfRect(props.toViewRect(mark)))
      })
    const ids = ['comment', 'measure', 'edit', 'pages', 'fill', 'protect', 'scan', 'compare', 'convert', 'check', 'batch']
    for (const id of ids) registerTask({ id, Panel, Overlay })
    const Icon = () => h('svg')
    for (const id of ['a', 'b', 'c']) {
      registerJob({ id, title: `Job ${id}`, blurb: 'Does a thing', icon: Icon, accepts: 'many', run: (files: any[]) => void ((window as any).ran = files.map((f) => f.name)) })
    }
    registerAsk({ Panel })
  }, MARK)
}

async function smallest(): Promise<void> {
  await studio.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
  await expect.poll(() => studio.page.evaluate(() => window.innerWidth)).toBe(1024)
}

const appearance = (mode: 'light' | 'dark') =>
  studio.page.evaluate((m) => window.studio.setAppearance({ mode: m, accent: 'coral', density: 'comfortable', background: 'plain' }), mode)

test('the whole rail fits at 1024 by 700, and overlays follow the page as it turns', async () => {
  const { page, dir, complaints } = studio
  await register()
  await smallest()
  await openFiles(studio, await fixtures.lease(dir))
  const rail = page.getByRole('navigation', { name: 'Tasks' })
  await expect(rail.getByRole('button')).toHaveText(
    ['Read', 'Comment', 'Measure', 'Edit', 'Pages', 'Fill & sign', 'Protect', 'Scan', 'Compare', 'Convert', 'Check', 'Batch']
  )
  expect(await rail.evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth])).toEqual([0, 0])

  await rail.getByRole('button', { name: 'Comment' }).click()
  await expect(page.getByRole('complementary', { name: 'Options' }).getByText('A panel')).toBeVisible()
  const mark = page.locator('[data-mark="1"]')

  // Where the mark should be, as fractions of the A4 page, for each turn.
  const [W, H] = [595, 842]
  const left = MARK.x / W
  const top = 1 - (MARK.y + MARK.h) / H
  const w = MARK.w / W
  const height = MARK.h / H
  const turned = [
    [left, top, w, height],
    [1 - top - height, left, height, w],
    [1 - left - w, 1 - top - height, w, height],
    [top, 1 - left - w, height, w]
  ]
  for (const [quarter, expected] of turned.entries()) {
    await page.evaluate((rotation) => {
      const { sessions } = (window as any).studioTest
      sessions.getState().update(sessions.getState().activeId, { rotation })
    }, quarter * 90)
    await expect
      .poll(async () => {
        const sheet = await page.locator('[data-page="1"]').boundingBox()
        const box = await mark.boundingBox()
        if (!sheet || !box) return 'not drawn'
        const got = [(box.x - sheet.x) / sheet.width, (box.y - sheet.y) / sheet.height, box.width / sheet.width, box.height / sheet.height]
        return got.every((value, i) => Math.abs(value - expected[i]) < 0.005) ? 'there' : got.join()
      })
      .toBe('there')
    const back = JSON.parse((await mark.getAttribute('data-back'))!)
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(back[key]).toBeCloseTo(MARK[key], 3)
  }

  for (const mode of ['light', 'dark'] as const) {
    await appearance(mode)
    await page.screenshot({ path: join(shots, `tasks-1024x700-${mode}.png`) })
  }
  await page.getByRole('banner').getByRole('button', { name: 'Ask' }).click()
  await expect(page.getByRole('complementary', { name: 'Ask' })).toBeVisible()
  await page.screenshot({ path: join(shots, 'ask-1024x700-dark.png') })
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('option', { name: 'Batch tools' })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Job a' })).toBeVisible()
  expect(complaints).toEqual([])
})

test('a job card takes chosen and dropped files, and dropped files open nothing else', async () => {
  const { app, page, dir } = studio
  await register()
  await smallest()
  // Home is drawn again with the cards.
  await openFiles(studio, await fixtures.lease(dir))
  await page.getByRole('button', { name: 'Home' }).click()
  const card = page.getByRole('list', { name: 'Tools' }).getByRole('button', { name: /Job a/ })
  await expect(card).toBeVisible()
  await page.screenshot({ path: join(shots, 'jobs-1024x700.png') })

  const one = await fixtures.lease(dir, 'one.pdf')
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, one)
  await card.click()
  await expect.poll(() => page.evaluate(() => (window as any).ran)).toEqual(['one.pdf'])

  // Real File objects, as a drop from Explorer carries.
  const two = await fixtures.lease(dir, 'two.pdf')
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.id = 'drop-source'
    document.body.append(input)
  })
  await page.locator('#drop-source').setInputFiles(two)
  await card.evaluate((element) => {
    const data = new DataTransfer()
    data.items.add(document.querySelector<HTMLInputElement>('#drop-source')!.files![0])
    for (const type of ['dragenter', 'dragover', 'drop']) {
      element.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
    }
  })
  await expect.poll(() => page.evaluate(() => (window as any).ran)).toEqual(['two.pdf'])
  await expect(page.getByText('Drop PDFs to open')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'two.pdf' })).toHaveCount(0)
})

test('text recognition works from the shipped files', async () => {
  const { page, complaints } = studio
  test.setTimeout(60000)
  const text = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 200
    const context = canvas.getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, 900, 200)
    context.fillStyle = 'black'
    context.font = '64px Arial'
    context.fillText('Harbour Lane 2027', 40, 120)
    const ocr = await (window as any).studioTest.createOcr()
    const { data } = await ocr.recognize(canvas)
    await ocr.terminate()
    return data.text
  })
  expect(text.trim()).toBe('Harbour Lane 2027')
  expect(complaints.filter((line) => /Content Security Policy/i.test(line))).toEqual([])
})
