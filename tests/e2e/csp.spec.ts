import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(__dirname, '../..')

// No screen of the app has a Select yet, so one is built for production here and
// shown under the policy taken from the built app.
test('opening a Select under the shipped policy logs no violation', async () => {
  const shipped = readFileSync(join(root, 'out/renderer/index.html'), 'utf8')
  const meta = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(shipped)![0]
  const work = mkdtempSync(join(tmpdir(), 'pdfstudio-csp-'))
  const { build } = await import('vite')
  await build({
    configFile: false,
    logLevel: 'error',
    root: join(root, 'tests/fixtures/csp'),
    base: './',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'shipped-csp', transformIndexHtml: (html) => html.replace('<!-- csp -->', meta) }],
    build: { outDir: join(work, 'dist') }
  })

  const app = await electron.launch({ args: [root, `--user-data-dir=${join(work, 'user')}`] })
  try {
    await app.firstWindow()
    const [page] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(({ BrowserWindow }, file) => {
        void new BrowserWindow({ width: 600, height: 400 }).loadFile(file)
      }, join(work, 'dist/index.html'))
    ])
    await page.getByRole('combobox', { name: 'Paper' }).waitFor()
    await page.evaluate(() => {
      ;(window as any).violations = []
      document.addEventListener('securitypolicyviolation', (e) => (window as any).violations.push(e.violatedDirective))
    })
    await page.getByRole('combobox', { name: 'Paper' }).click()
    await page.getByRole('option', { name: 'A4' }).waitFor()
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => (window as any).violations)).toEqual([])
  } finally {
    await app.close()
    rmSync(work, { recursive: true, force: true, maxRetries: 5 })
  }
})
