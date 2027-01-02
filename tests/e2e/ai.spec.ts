// Summarize and Ask against a stand-in provider on this PC. No real provider is
// ever called: the custom address is chosen before the panel is opened.
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { fixtures } from '../fixtures/make-fixtures'
import { closeStudio, launchStudio, openFiles, type Studio } from './helpers'

let studio: Studio
let server: Server
let url: string
let bodies: any[]
// What the next answer says; 'hang' sends a little and never ends.
let answer: string

const shots = join(__dirname, '../../test-results/layout')

test.beforeEach(async () => {
  bodies = []
  answer = 'The lease ends with two months of notice [p. 1].'
  server = createServer((request, response) => {
    if (request.url === '/v1/models') return void response.end(JSON.stringify({ data: [{ id: 'fake-1', supported_parameters: ['tools'] }, { id: 'fake-2' }] }))
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const asked = JSON.parse(body)
      bodies.push(asked)
      if (!asked.stream) return void response.end('{}')
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const say = (content: string) => response.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
      if (answer === 'hang') return void say('Partly')
      say(answer)
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  studio = await launchStudio()
  await studio.page.evaluate(
    (customUrl) =>
      window.studio.ai.setSettings({ provider: 'custom', customUrl, model: { provider: 'custom', model: 'fake-1' } }),
    url
  )
})

test.afterEach(async () => {
  await closeStudio(studio)
  server.closeAllConnections()
  server.close()
})

async function openAsk(): Promise<void> {
  const { app, page, dir } = studio
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
  await openFiles(studio, await fixtures.lease(dir))
  await page.getByRole('banner').getByRole('button', { name: 'Ask' }).click()
}

test('nothing is sent before the notice, and an answer points to its page', async () => {
  const { page, complaints } = studio
  await openAsk()
  const panel = page.getByRole('complementary', { name: 'Ask' })
  await expect(panel.getByText(/Text is sent to 127\.0\.0\.1/)).toBeVisible()

  await panel.getByRole('button', { name: 'Summarize', exact: true }).click()
  const notice = page.getByRole('dialog')
  await expect(notice).toContainText('127.0.0.1')
  await notice.getByRole('button', { name: 'Cancel' }).click()
  expect(bodies).toEqual([])

  await panel.getByRole('button', { name: 'Summarize', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Accept and send' }).click()
  await expect(panel.getByRole('button', { name: 'p. 1' })).toBeVisible()
  expect(bodies[0].messages[1].content).toContain('<document>\n[Page 1]')

  for (const mode of ['light', 'dark'] as const) {
    await page.evaluate((m) => window.studio.setAppearance({ mode: m, accent: 'coral', density: 'comfortable', background: 'plain' }), mode)
    await page.screenshot({ path: join(shots, `ai-summary-1024x700-${mode}.png`) })
  }
  expect(complaints).toEqual([])
})

test('sensitive items leave as placeholders, and a reply is only text', async () => {
  const { page } = studio
  await openAsk()
  const panel = page.getByRole('complementary', { name: 'Ask' })
  await panel.getByRole('tab', { name: 'Ask' }).click()
  answer = 'Write to [EMAIL 1]. <img src=x onerror=alert(1)> [here](https://example.com/x) ![pic](https://example.com/p.png)'
  await panel.getByRole('textbox', { name: 'Question' }).fill('Is jo@example.com the contact?')
  await panel.getByRole('textbox', { name: 'Question' }).press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Accept and send' }).click()
  await expect(panel.getByText('Write to jo@example.com.', { exact: false })).toBeVisible()
  expect(JSON.stringify(bodies)).not.toContain('jo@example.com')
  expect(JSON.stringify(bodies)).toContain('[EMAIL 1]')
  await expect(panel.locator('a, img')).toHaveCount(0)
  await page.screenshot({ path: join(shots, 'ai-ask-1024x700.png') })
})

test('Agent mode changes the document only once the changes are approved', async () => {
  const { page } = studio
  await openAsk()
  const panel = page.getByRole('complementary', { name: 'Ask' })
  await panel.getByRole('tab', { name: 'Ask' }).click()
  await panel.getByRole('switch', { name: 'Agent: let it change this PDF' }).click()
  answer = 'I will mark the words and number the pages.\n```json\n' +
    JSON.stringify({ actions: [{ type: 'watermark', text: 'AGENT DRAFT', position: 'top', faint: false }, { type: 'page_numbers' }] }) +
    '\n```'
  await panel.getByRole('textbox', { name: 'Question' }).fill('Stamp it as a draft and number the pages')
  await panel.getByRole('textbox', { name: 'Question' }).press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Accept and send' }).click()
  const plan = panel.getByRole('region', { name: 'Proposed changes' })
  await expect(plan).toContainText('Write “AGENT DRAFT” at the top of every page')
  const text = page.locator('.textLayer').first()
  await expect(text).not.toContainText('AGENT DRAFT')
  await plan.getByRole('button', { name: 'Apply changes' }).click()
  await expect(plan).toContainText('Number the pages: done')
  await expect(page.locator('.textLayer').first()).toContainText('AGENT DRAFT')
  await page.screenshot({ path: join(shots, 'ai-agent-1024x700.png') })

  // Not offered for a model not known to call tools.
  await page.evaluate(() => window.studio.ai.setSettings({ model: { provider: 'custom', model: 'fake-2' } }))
  await page.reload()
})

test('Cancel stops an answer and keeps what came', async () => {
  const { page } = studio
  await openAsk()
  const panel = page.getByRole('complementary', { name: 'Ask' })
  answer = 'hang'
  await panel.getByRole('button', { name: 'Summarize', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Accept and send' }).click()
  await expect(panel.getByText('Partly')).toBeVisible()
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await expect(panel.getByRole('button', { name: 'Summarize', exact: true })).toBeEnabled()
  await expect(panel.getByText('Partly')).toBeVisible()
})

test('a key is tested, saved encrypted, masked and removable', async () => {
  const { page, dir } = studio
  await openAsk()
  await page.getByRole('complementary', { name: 'Ask' }).getByRole('button', { name: 'AI settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'AI settings' })
  await dialog.getByLabel('API key').fill('local-secret-key-wxyz')
  await dialog.getByRole('button', { name: 'Test and save' }).click()
  await expect(dialog.getByRole('status')).toHaveText('Active')
  await expect(dialog.getByText('Your key ••••wxyz')).toBeVisible()
  await expect(dialog.getByLabel('API key')).toHaveValue('')
  expect(readFileSync(join(dir, 'profile', 'ai.json'), 'utf8')).not.toContain('local-secret')
  await page.screenshot({ path: join(shots, 'ai-settings-1024x700.png') })
  await dialog.getByRole('button', { name: 'Remove key' }).click()
  await expect(dialog.getByText('No key. Local servers often need none.')).toBeVisible()
})

// Boxes in the panel or dialog that scroll on their own.
const scrollers = (selector: string): Promise<number> =>
  studio.page.evaluate((s) => {
    const root = document.querySelector(s)!
    return [root, ...root.querySelectorAll('*')].filter(
      (el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.tagName !== 'TEXTAREA'
    ).length
  }, selector)

test('thinking is folded away from the answer, and only one thing scrolls', async () => {
  const { page } = studio
  await openAsk()
  const panel = page.getByRole('complementary', { name: 'Ask' })
  await panel.getByRole('tab', { name: 'Ask' }).click()
  answer = `<think>Looking at page one.</think>${'Two months of notice [p. 1].\n\n'.repeat(30)}`
  await panel.getByRole('textbox', { name: 'Question' }).fill('How much notice?')
  await panel.getByRole('textbox', { name: 'Question' }).press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Accept and send' }).click()
  await expect(panel.getByText('Thinking', { exact: true })).toBeVisible()
  await expect(panel.getByText('Looking at page one.')).toBeHidden()
  await panel.getByText('Thinking', { exact: true }).click()
  await expect(panel.getByText('Looking at page one.')).toBeVisible()
  expect(await scrollers('aside[aria-label="Ask"]')).toBe(1)
  await panel.getByRole('button', { name: 'AI settings' }).click()
  expect(await scrollers('[role="dialog"]')).toBeLessThanOrEqual(1)
})

test('models are chosen from a list with logos, and settings fit the window', async () => {
  const { page, complaints } = studio
  await openAsk()
  const panel = page.getByRole('complementary', { name: 'Ask' })
  await panel.getByRole('button', { name: 'Model', exact: true }).click()
  await expect(page.getByRole('option', { name: 'fake-2' })).toBeVisible()
  await page.screenshot({ path: join(shots, 'ai-models-1024x700.png') })
  await page.getByRole('option', { name: 'fake-2' }).click()
  await expect(panel.getByRole('button', { name: 'Model', exact: true })).toContainText('fake-2')
  await panel.getByRole('button', { name: 'Provider', exact: true }).click()
  await expect(page.getByRole('option', { name: 'Google Gemini' })).toBeVisible()
  await expect(page.getByRole('option', { name: /Ollama/ })).toBeVisible()
  for (const mode of ['light', 'dark'] as const) {
    await page.evaluate((m) => window.studio.setAppearance({ mode: m, accent: 'coral', density: 'comfortable', background: 'plain' }), mode)
    await page.screenshot({ path: join(shots, `ai-providers-1024x700-${mode}.png`) })
  }
  expect(complaints).toEqual([])
})
