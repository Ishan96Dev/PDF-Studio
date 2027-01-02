import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(__dirname, '../..')

// CSS module sources are plain CSS, so they are checked here in a real engine,
// on a blank page that carries the tokens, one module and matching markup.
let app: ElectronApplication
let userData: string

test.beforeAll(async () => {
  userData = mkdtempSync(join(tmpdir(), 'pdfstudio-css-'))
  app = await electron.launch({ args: [root, `--user-data-dir=${userData}`], colorScheme: null })
  await app.firstWindow()
})

test.afterAll(async () => {
  await app.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 5 })
})

async function show(module: string, body: string, forced: 'active' | 'none'): Promise<Page> {
  const read = (file: string) => readFileSync(join(root, 'src/renderer/src', file), 'utf8')
  const html = `<!doctype html><html data-theme="light" data-accent="coral"><style>${read('theme/tokens.css')}${read(`ui/${module}.module.css`)}</style><body>${body}</body></html>`
  const [page] = await Promise.all([
    app.waitForEvent('window'),
    app.evaluate(({ BrowserWindow }, url) => {
      void new BrowserWindow({ width: 600, height: 400 }).loadURL(url)
    }, `data:text/html;base64,${Buffer.from(html).toString('base64')}`)
  ])
  await page.waitForLoadState()
  await page.emulateMedia({ forcedColors: forced, reducedMotion: 'reduce' })
  return page
}

const style = (page: Page, selector: string, property: string) =>
  page.locator(selector).evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property)

test('a focused field has an outline that survives contrast themes', async () => {
  const page = await show('Field', '<div class="box"><input class="input"></div>', 'active')
  await page.locator('input').focus()
  expect(await style(page, '.box', 'outline-style')).toBe('solid')
  await page.close()
})

// The pixel an element's background produces on the canvas. Two different colour
// strings can paint the same, for example any alpha of white on white.
const painted = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const context = document.createElement('canvas').getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, 1, 1)
    context.fillStyle = getComputedStyle(el).backgroundColor
    context.fillRect(0, 0, 1, 1)
    return context.getImageData(0, 0, 1, 1).data.join()
  })

for (const [module, body, mark, ground] of [
  ['Toggle', '<button class="track" data-state="unchecked"><span class="thumb" data-state="unchecked"></span></button>', '.thumb', '.track'],
  ['Toggle', '<button class="track" data-state="checked"><span class="thumb" data-state="checked"></span></button>', '.thumb', '.track'],
  ['RadioGroup', '<button class="radio" data-state="checked"><span class="dot" style="display:block"></span></button>', '.dot', '.radio'],
  ['Slider', '<span class="track" style="display:block"><span class="range"></span></span>', '.range', '.track'],
  ['Slider', '<span class="track" style="display:block"></span>', '.track', 'body'],
  ['IconButton', '<button class="button" id="on" aria-pressed="true">a</button><button class="button" id="off">b</button>', '#on', '#off'],
  ['Menu', '<div class="panel"><div class="item" id="on" data-highlighted>a</div><div class="item" id="off">b</div></div>', '#on', '#off'],
  ['CommandPalette', '<div class="item" id="on" data-selected="true">a</div><div class="item" id="off" data-selected="false">b</div>', '#on', '#off'],
  ['DatePicker', '<table><tbody><tr><td class="day selected"><button class="dayButton" id="on">1</button></td><td class="day"><button class="dayButton" id="off">2</button></td></tr></tbody></table>', '#on', '#off'],
  ['Tabs', '<div class="list"><button class="tab" id="on" data-state="active">a</button><button class="tab" id="off" data-state="inactive">b</button></div>', '#on', '#off'],
  ['ProgressBar', '<div class="track"><div class="indicator" style="width:50%"></div></div>', '.indicator', '.track']
]) {
  test(`${module}: ${mark} stands out from ${ground} in contrast themes (${body.includes('"checked"') ? 'on' : 'default'})`, async () => {
    const page = await show(module, body, 'active')
    expect(await painted(page, mark)).not.toBe(await painted(page, ground))
    // Real Windows themes repaint even these backgrounds unless adjustment is off.
    expect(await style(page, mark, 'forced-color-adjust')).toBe('none')
    await page.close()
  })
}

// A transparent outline is painted in contrast themes, so only the marked row may have one.
for (const [module, body] of [
  ['Menu', '<div class="item" id="on" data-highlighted>a</div><div class="item" id="off">b</div>'],
  ['CommandPalette', '<div class="item" id="on" data-selected="true">a</div><div class="item" id="off" data-selected="false">b</div>'],
  ['CommandPalette', '<div class="search" id="on"><input class="input" autofocus></div><div class="search" id="off"><input class="input"></div>']
]) {
  test(`${module}: only the marked ${body.includes('search') ? 'search row' : 'row'} is outlined`, async () => {
    const page = await show(module, body, 'active')
    if (body.includes('search')) await page.locator('#on input').focus()
    expect(await style(page, '#on', 'outline-style')).toBe('solid')
    expect(await style(page, '#off', 'outline-style')).toBe('none')
    await page.close()
  })
}

// What a system colour keyword computes to in this page.
const system = (page: Page, keyword: string) =>
  page.evaluate((colour) => {
    const probe = document.body.appendChild(document.createElement('span'))
    probe.style.cssText = `forced-color-adjust:none;color:${colour}`
    return getComputedStyle(probe).color
  }, keyword)

for (const [name, module, body, colour] of [
  ['active tab', 'Tabs', '<button class="tab" data-state="active">a</button>', 'HighlightText'],
  ['selected day', 'DatePicker', '<table><tbody><tr><td class="selected"><button class="dayButton">1</button></td></tr></tbody></table>', 'CanvasText']
]) {
  test(`the focus ring of the ${name} uses a system colour`, async () => {
    const page = await show(module, body, 'active')
    await page.locator('button').focus()
    expect(await style(page, 'button', 'outline-style')).toBe('solid')
    expect(await style(page, 'button', 'outline-color')).toBe(await system(page, colour))
    await page.close()
  })
}

test('tab panel text starts where the first tab label does', async () => {
  const page = await show('Tabs', '<div class="list"><button class="tab">Pages</button></div><div class="panel">Text</div>', 'none')
  const left = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().left
    })
  expect(await left('.panel')).toBe(await left('.tab'))
  await page.close()
})

test('swatches keep their colour in contrast themes', async () => {
  const page = await show('ColorPicker', '<button class="swatch" style="background:#0F766E"></button>', 'active')
  expect(await style(page, '.swatch', 'background-color')).toBe('rgb(15, 118, 110)')
  await page.close()
})

test('a pressed icon button keeps its accent fill under the pointer', async () => {
  const page = await show('IconButton', '<button class="button" id="on" aria-pressed="true">a</button><button class="button" id="off">b</button>', 'none')
  await page.hover('#off')
  const plainHover = await style(page, '#off', 'background-color')
  await page.hover('#on')
  const pressedHover = await style(page, '#on', 'background-color')
  expect(pressedHover).not.toBe(plainHover)
  await page.close()
})
