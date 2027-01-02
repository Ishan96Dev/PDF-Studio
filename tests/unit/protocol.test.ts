import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { APP_URL, isAppUrl, rendererFile, serve } from '../../src/main/protocol'

let work: string
let root: string

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'pdfstudio-protocol-'))
  root = join(work, 'renderer')
  mkdirSync(join(root, 'assets'), { recursive: true })
  writeFileSync(join(root, 'index.html'), '<!doctype html>')
  writeFileSync(join(root, 'assets', 'pdf.worker.min-x.mjs'), 'export {}')
  writeFileSync(join(root, 'assets', 'a b.css'), 'body{}')
  writeFileSync(join(work, 'secret.txt'), 'secret')
})

afterAll(() => rmSync(work, { recursive: true, force: true }))

const get = (url: string, method = 'GET') => serve({ url, method }, root)

describe('rendererFile', () => {
  it('maps a path of the app to a file in the renderer folder', () => {
    expect(rendererFile(APP_URL, root)).toBe(join(root, 'index.html'))
    expect(rendererFile('app://studio/assets/a%20b.css?x=1#y', root)).toBe(join(root, 'assets', 'a b.css'))
  })

  it.each([
    // Dot segments, plain and encoded.
    'app://studio/../secret.txt',
    'app://studio/assets/../../secret.txt',
    'app://studio/%2e%2e/secret.txt',
    'app://studio/%2E./secret.txt',
    'app://studio/..%2fsecret.txt',
    'app://studio/assets%2f..%2f..%2fsecret.txt',
    'app://studio/..%5csecret.txt',
    'app://studio/..\\secret.txt',
    'app://studio/%252e%252e%252fsecret.txt/../x',
    // Absolute paths, drives, streams, shares.
    'app://studio//secret.txt',
    'app://studio/C:/Windows/win.ini',
    'app://studio/C%3a%5cWindows%5cwin.ini',
    'app://studio/%5c%5cserver%5cshare',
    'app://studio/%2fetc%2fpasswd',
    'app://studio/index.html::$DATA',
    'app://studio/index.html%00.css',
    // Not ours.
    'app://other/index.html',
    'app://studio.evil/index.html',
    'app://studio:80/index.html',
    'app://user@studio/index.html',
    'file:///C:/Windows/win.ini',
    'https://studio/index.html',
    // Nothing named, or not readable as an address.
    'app://studio/',
    'app://studio/%ff',
    'not a url'
  ])('refuses %s', (url) => {
    expect(rendererFile(url, root)).toBeNull()
  })
})

describe('serve', () => {
  it('sends the page with its policy', async () => {
    const response = await get(APP_URL)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<!doctype html>')
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    const policy = response.headers.get('content-security-policy')!
    expect(policy).toContain("default-src 'self'")
    expect(policy).not.toContain('eval')
    expect(policy).toContain("object-src 'none'")
  })

  // The worker takes its policy from its own response, and it parses the files.
  it('sends a script with a policy that allows WebAssembly and nothing else new', async () => {
    const response = await get('app://studio/assets/pdf.worker.min-x.mjs')
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    const policy = response.headers.get('content-security-policy')!
    expect(policy).toContain("default-src 'self'")
    expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval'")
    expect(policy).not.toContain("'unsafe-eval'")
    expect(policy).not.toContain('unsafe-inline')
  })

  it('answers what it will not serve with not found, and no content', async () => {
    for (const url of ['app://studio/..%2fsecret.txt', 'app://studio/missing.js', 'app://studio/assets', 'app://other/index.html']) {
      const response = await get(url)
      expect(response.status, url).toBe(404)
      expect(await response.text(), url).toBe('')
    }
  })

  it('only reads', async () => {
    expect((await get(APP_URL, 'POST')).status).toBe(405)
  })
})

describe('isAppUrl', () => {
  it('knows the pages of the app and no others', () => {
    expect(isAppUrl(APP_URL)).toBe(true)
    for (const url of ['app://other/index.html', 'file:///C:/index.html', 'https://studio/', 'app://studio:1/', 'about:blank', '']) {
      expect(isAppUrl(url), url).toBe(false)
    }
  })
})
