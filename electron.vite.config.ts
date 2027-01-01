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
      .filter((file) => !/quickjs/i.test(file))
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

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), devCsp, pdfjsAssets]
  }
})
