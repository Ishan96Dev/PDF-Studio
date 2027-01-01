import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { PDFDocument } from '@cantoo/pdf-lib'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Outside Electron, the electron package is the path of its executable.
const electronExe = require('electron') as unknown as string

let app: ElectronApplication
let dir: string
let userData: string

const args = (...files: string[]): string[] => ['.', `--user-data-dir=${userData}`, ...files]

async function makePdf(name: string): Promise<string> {
  const doc = await PDFDocument.create()
  doc.addPage()
  const path = join(dir, name)
  writeFileSync(path, await doc.save())
  return path
}

// Starts the app again as "Open with" does, and waits for that process to hand over and exit.
const secondInstance = (file: string): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const child = spawn(electronExe, args(file), { stdio: 'ignore' })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('The second instance did not exit'))
    }, 15000)
    child.on('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })

// Collects the names of the files the main process hands to the page.
async function watchOpenedFiles(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const names: string[] = []
    ;(window as any).opened = names
    window.studio.onOpenFiles((files) => names.push(...files.map((f) => `${f.name}:${f.data.length > 0}`)))
  })
  return () => page.evaluate(() => (window as any).opened as string[])
}

// Opens a file through the real dialog channel, with the dialog answered for it.
async function openViaDialog(page: Page, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, path)
  await page.evaluate(() => window.studio.openDialog())
}

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-open-'))
  userData = join(dir, 'profile')
})

test.afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

test('a file given at launch reaches the page once', async () => {
  const path = await makePdf('at launch.pdf')
  app = await electron.launch({ args: args(path) })
  const page = await app.firstWindow()
  const opened = await watchOpenedFiles(page)
  await expect.poll(opened).toEqual(['at launch.pdf:true'])
  expect((await page.evaluate(() => window.studio.listRecents())).map((r) => r.path)).toEqual([path])

  await page.reload()
  const again = await watchOpenedFiles(page)
  await page.waitForTimeout(500)
  expect(await again()).toEqual([])
})

test('a second instance hands its file to the running window', async () => {
  app = await electron.launch({ args: args() })
  const page = await app.firstWindow()
  const opened = await watchOpenedFiles(page)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())

  expect(await secondInstance(await makePdf('spaced résumé.pdf'))).toBe(0)

  await expect.poll(opened).toEqual(['spaced résumé.pdf:true'])
  expect(app.windows()).toHaveLength(1)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false)
})

test('the dialog and dropped files open PDFs and record them', async () => {
  app = await electron.launch({ args: args() })
  const page = await app.firstWindow()
  await openViaDialog(page, await makePdf('from dialog.pdf'))

  // A file input gives real File objects, as a drop does.
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.id = 'drop'
    input.multiple = true
    document.body.append(input)
  })
  await page.setInputFiles('#drop', await makePdf('dropped.pdf'))
  const dropped = await page.evaluate(async () => {
    const input = document.getElementById('drop') as HTMLInputElement
    return (await window.studio.openDropped([...input.files!])).map((f) => f.name)
  })
  expect(dropped).toEqual(['dropped.pdf'])

  // A File made by the page has no path, so it opens nothing.
  expect(await page.evaluate(() => window.studio.openDropped([new File(['x'], 'C:\\a.pdf')]))).toEqual([])

  const names = (await page.evaluate(() => window.studio.listRecents())).map((r) => r.name)
  expect(names).toEqual(['dropped.pdf', 'from dialog.pdf'])
})

test('only recent paths can be opened, and a deleted one is removed', async () => {
  app = await electron.launch({ args: args() })
  const page = await app.firstWindow()
  const openRecent = (path: string): Promise<string> =>
    page.evaluate(
      (p) =>
        window.studio.openRecent(p).then(
          (file) => file.name,
          (error: Error) => error.message
        ),
      path
    )

  expect(await openRecent(await makePdf('never opened.pdf'))).toBe("That file is not in your recent files.")

  const path = await makePdf('gone.pdf')
  await openViaDialog(page, path)
  expect(await openRecent(path)).toBe('gone.pdf')
  rmSync(path)
  expect(await openRecent(path)).toBe('gone.pdf no longer exists. It was removed from recent files.')
  expect(await page.evaluate(() => window.studio.listRecents())).toEqual([])
})

// Task 6 adds the tabs; remove fixme then.
test.fixme('a second instance opens a tab in the existing window', async () => {
  app = await electron.launch({ args: args() })
  const page = await app.firstWindow()
  await expect(page.getByRole('banner')).toBeVisible()
  await secondInstance(await makePdf('spaced résumé.pdf'))
  await expect(page.getByRole('tab', { name: /spaced résumé\.pdf/ })).toBeVisible()
  expect(app.windows()).toHaveLength(1)
})

// Task 6 adds the recents list on Home; remove fixme then.
test.fixme('a recent whose file was deleted shows an error toast and is removed', async () => {
  app = await electron.launch({ args: args() })
  const page = await app.firstWindow()
  const path = await makePdf('gone.pdf')
  await openViaDialog(page, path)
  rmSync(path)
  await page.reload()
  await page.getByRole('button', { name: /gone\.pdf/ }).click()
  await expect(page.getByText('gone.pdf no longer exists.')).toBeVisible()
  await expect(page.getByRole('button', { name: /gone\.pdf/ })).toHaveCount(0)
})
