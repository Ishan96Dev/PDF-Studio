import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type Studio = { app: ElectronApplication; page: Page; dir: string; complaints: string[] }

// The app with a private profile, and everything it complains about.
export async function launchStudio(): Promise<Studio> {
  const dir = mkdtempSync(join(tmpdir(), 'pdfstudio-e2e-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${join(dir, 'profile')}`], colorScheme: null })
  const page = await app.firstWindow()
  const complaints: string[] = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  page.on('pageerror', (error) => complaints.push(String(error)))
  await expect(page.getByRole('banner')).toBeVisible()
  return { app, page, dir, complaints }
}

// Without asking: a window with unsaved changes would wait for an answer.
export async function closeStudio({ app, dir }: Studio): Promise<void> {
  const closed = app.waitForEvent('close')
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await closed
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}

// Opens files as a user would, answering the dialog.
export async function openFiles({ app, page }: Studio, ...paths: string[]): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: chosen })) as typeof dialog.showOpenDialog
  }, paths)
  await page.keyboard.press('Control+o')
}
