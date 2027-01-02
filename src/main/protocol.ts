// The renderer is served from app://studio, not from file://, so that every
// response carries a policy: a worker takes its policy from its own response,
// and the PDF.js worker parses files nobody vouches for.
import { readFile } from 'node:fs/promises'
import { extname, isAbsolute, join, relative } from 'node:path'

export const APP_SCHEME = 'app'
const HOST = 'studio'
export const APP_URL = `${APP_SCHEME}://${HOST}/index.html`

const PAGE_POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
// For a worker. PDF.js decodes some images with WebAssembly.
const SCRIPT_POLICY =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'; form-action 'none'"

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gz': 'application/gzip',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2'
}

export function isAppUrl(url: string): boolean {
  try {
    const { protocol, host, username, password } = new URL(url)
    return protocol === `${APP_SCHEME}:` && host === HOST && !username && !password
  } catch {
    return false
  }
}

// The file in the renderer folder that an address names, or null.
export function rendererFile(url: string, root: string): string | null {
  if (!isAppUrl(url)) return null
  // Looked at as written: parsing the address would quietly resolve dot segments.
  if (/(^|[/\\])(\.|%2e){2}([/\\?#]|%2f|%5c|$)/i.test(url)) return null
  const { port, pathname } = new URL(url)
  if (port) return null
  let path: string
  try {
    path = decodeURIComponent(pathname)
  } catch {
    return null
  }
  // No backslash, drive or stream, nor an end to the string.
  if (/[\\:\0]/.test(path)) return null
  const parts = path.slice(1).split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  const file = join(root, ...parts)
  const inside = relative(root, file)
  return inside.startsWith('..') || isAbsolute(inside) ? null : file
}

const nothing = (status: number): Response => new Response(null, { status })

export async function serve(request: { url: string; method: string }, root: string): Promise<Response> {
  if (request.method !== 'GET') return nothing(405)
  const file = rendererFile(request.url, root)
  if (!file) return nothing(404)
  let data: Uint8Array<ArrayBuffer>
  try {
    data = new Uint8Array(await readFile(file))
  } catch {
    return nothing(404)
  }
  const type = extname(file).toLowerCase()
  return new Response(data, {
    headers: {
      'Content-Type': TYPES[type] ?? 'application/octet-stream',
      'Content-Security-Policy': type === '.js' || type === '.mjs' ? SCRIPT_POLICY : PAGE_POLICY,
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
