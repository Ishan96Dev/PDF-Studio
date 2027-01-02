import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

// The dev server injects an inline React refresh script and a websocket, which
// the shipped policy forbids. Relax it for `npm run dev` only.
const devCsp: Plugin = {
  name: 'dev-csp',
  apply: 'serve',
  transformIndexHtml: (html) =>
    html.replace(
      "default-src 'self'",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' ws:"
    )
}

// The data PDF.js reads at run time, shipped beside the page so nothing comes
// from a network. quickjs is the engine for PDF scripting, which is not used.
const pdfjsRoot = join(__dirname, 'node_modules/pdfjs-dist')
const pdfjsFiles = (): string[] =>
  ['cmaps', 'standard_fonts', 'wasm', 'iccs'].flatMap((folder) =>
    readdirSync(join(pdfjsRoot, folder))
      // Liberation is under the GPL, and Windows has fonts that stand in for it:
      // PDF.js asks for the system's first.
      .filter((file) => !/quickjs|liberation/i.test(file))
      .map((file) => `${folder}/${file}`)
  )

const pdfjsAssets: Plugin = {
  name: 'pdfjs-assets',
  generateBundle() {
    for (const file of pdfjsFiles()) {
      this.emitFile({ type: 'asset', fileName: `pdfjs/${file}`, source: readFileSync(join(pdfjsRoot, file)) })
    }
  },
  configureServer(server) {
    const files = new Set(pdfjsFiles())
    server.middlewares.use('/pdfjs', (req, res, next) => {
      const file = (req.url ?? '').split('?')[0].slice(1)
      if (!files.has(file)) return next()
      if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
      if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
      res.end(readFileSync(join(pdfjsRoot, file)))
    })
  }
}

// A package may not ship unless THIRD-PARTY-NOTICES.md names it, and with it
// its license, which is looked over when the name is added.
const notices: Plugin = {
  name: 'notices',
  apply: 'build',
  generateBundle(_options, bundle) {
    const listed = readFileSync(join(__dirname, 'THIRD-PARTY-NOTICES.md'), 'utf8')
    const missing = new Set<string>()
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue
      for (const [id, module] of Object.entries(chunk.modules)) {
        const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id)?.[1]
        if (name && module.renderedLength > 0 && !listed.includes(`| ${name} |`)) missing.add(name)
      }
    }
    if (missing.size) this.error(`Not in THIRD-PARTY-NOTICES.md: ${[...missing].sort().join(', ')}`)
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), devCsp, pdfjsAssets, notices]
  }
})
