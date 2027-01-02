import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from '@cantoo/pdf-lib'
import { fixtures, LOCKED_PASSWORD } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio

test.beforeEach(async () => void (studio = await launchStudio()))
test.afterEach(async () => closeStudio(studio))

const turn = async (): Promise<void> => {
  // The document is in front, and its page drawn.
  await expect(studio.page.locator('[data-page="1"] canvas')).toBeVisible()
  await studio.page.evaluate(() => {
    const { applyEdit, sessions } = (window as any).studioTest
    return applyEdit(sessions.getState().activeId, { type: 'core.rotatePages', pages: [1], by: 90 })
  })
}

const state = () =>
  studio.page.evaluate(async () => {
    const session = (window as any).studioTest.sessions.getState().sessions[0]
    return session && { turned: (await session.doc.getPage(1)).rotate, dirty: session.dirty, path: session.path }
  })

const turnedOnDisk = async (path: string, password?: string): Promise<number> =>
  (await PDFDocument.load(readFileSync(path), { password })).getPage(0).getRotation().angle

const dialog = (name: string) => studio.page.getByRole('dialog', { name })
const button = (name: string) => studio.page.getByRole('button', { name, exact: true })

test('an edit is undone, redone, saved after asking, and saved as a new file', async () => {
  const { app, page, dir, complaints } = studio
  const path = await fixtures.lease(dir)
  await openFiles(studio, path)
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  await expect(button('Save')).toBeDisabled()

  await turn()
  await expect.poll(state).toMatchObject({ turned: 90, dirty: true })
  await expect(page.getByRole('img', { name: 'Unsaved changes' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect.poll(state).toMatchObject({ turned: 0, dirty: false })
  await page.keyboard.press('Control+y')
  await expect.poll(state).toMatchObject({ turned: 90, dirty: true })

  await page.keyboard.press('Control+s')
  await expect(dialog('Replace the original file?')).toBeVisible()
  await dialog('Replace the original file?').getByRole('button', { name: 'Cancel' }).click()
  expect(await turnedOnDisk(path)).toBe(0)
  await page.keyboard.press('Control+s')
  await dialog('Replace the original file?').getByRole('button', { name: 'Replace' }).click()
  await expect.poll(state).toMatchObject({ dirty: false })
  expect(await turnedOnDisk(path)).toBe(90)

  const copy = join(dir, 'copy.pdf')
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: chosen })) as typeof dialog.showSaveDialog
  }, copy)
  await turn()
  await page.keyboard.press('Control+Shift+S')
  await expect.poll(state).toMatchObject({ dirty: false, path: copy })
  await expect(page.getByRole('tab', { name: 'copy.pdf' })).toBeVisible()
  expect(await turnedOnDisk(copy)).toBe(180)
  expect(await turnedOnDisk(path)).toBe(90)
  expect(complaints).toEqual([])
})

test('closing a changed tab or window asks first', async () => {
  const { app, page, dir } = studio
  const path = await fixtures.lease(dir)
  await openFiles(studio, path)
  await turn()

  await page.keyboard.press('Control+w')
  await dialog('Save changes?').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('tab', { name: 'sample-lease.pdf' })).toBeVisible()

  const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closeWindow()
  await expect(dialog('Save changes?')).toBeVisible()
  await dialog('Save changes?').getByRole('button', { name: 'Cancel' }).click()
  // Still open.
  await expect(page.getByRole('tab', { name: 'sample-lease.pdf' })).toBeVisible()

  await button('Close sample-lease.pdf').click()
  await dialog('Save changes?').getByRole('button', { name: "Don't save" }).click()
  await expect(page.getByRole('tab', { name: 'sample-lease.pdf' })).toHaveCount(0)
  expect(await turnedOnDisk(path)).toBe(0)
})

test("a window closes once Don't save is chosen", async () => {
  const { app, dir } = studio
  await openFiles(studio, await fixtures.lease(dir))
  await turn()
  const closed = studio.page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await dialog('Save changes?').getByRole('button', { name: "Don't save" }).click()
  await closed
})

test('a protected file stays protected when edited and saved', async () => {
  const { page, dir } = studio
  const path = await fixtures.locked(dir)
  await openFiles(studio, path)
  await page.getByRole('textbox', { name: 'Password' }).fill(LOCKED_PASSWORD)
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible()
  // The owner password is not known, so the first edit asks.
  const edited = turn()
  await dialog('The owner password cannot be kept').getByRole('button', { name: 'Edit anyway' }).click()
  await edited
  // The edited document is read with the password already given.
  await expect(page.getByRole('dialog', { name: 'Password required' })).toHaveCount(0)
  await page.keyboard.press('Control+s')
  await dialog('Replace the original file?').getByRole('button', { name: 'Replace' }).click()
  await expect.poll(state).toMatchObject({ dirty: false })
  await expect(PDFDocument.load(readFileSync(path))).rejects.toThrow()
  expect(await turnedOnDisk(path, LOCKED_PASSWORD)).toBe(90)
})

test('a file changed on disk is read again when opened again', async () => {
  const { page, dir } = studio
  const path = await fixtures.lease(dir)
  await openFiles(studio, path)
  await expect(page.getByRole('contentinfo')).toContainText('Page 1 of 6')
  await fixtures.scanned(dir, 'sample-lease.pdf')
  await openFiles(studio, path)
  await expect(page.getByRole('contentinfo')).toContainText('Page 1 of 1')
})

test('a crashed page is reloaded after saying so', async () => {
  const { app } = studio
  await app.evaluate(({ BrowserWindow, dialog }) => {
    dialog.showMessageBox = (async (_window: unknown, options: { message: string }) => {
      ;(globalThis as any).told = options.message
      return { response: 0, checkboxChecked: false }
    }) as unknown as typeof dialog.showMessageBox
    BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).told)).toContain('will reload')
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]
          .webContents.executeJavaScript('document.querySelector("header")?.textContent')
          .catch(() => null)
      )
    )
    .toContain('PDF Studio')
})
