import { defineConfig, loadEnv } from 'electron-vite'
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

// Files read at run time, shipped beside the page so nothing comes from a
// network. Keys are the addresses under `folder`, values the files on disk.
function shipped(folder: string, files: () => Record<string, string>): Plugin {
  return {
    name: `${folder}-assets`,
    generateBundle() {
      for (const [name, path] of Object.entries(files())) {
        this.emitFile({ type: 'asset', fileName: `${folder}/${name}`, source: readFileSync(path) })
      }
    },
    configureServer(server) {
      const known = files()
      server.middlewares.use(`/${folder}`, (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1)
        if (!Object.hasOwn(known, name)) return next()
        if (name.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
        if (name.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        res.end(readFileSync(known[name]))
      })
    }
  }
}

const modules = join(__dirname, 'node_modules')

// The data PDF.js reads. quickjs is the engine for PDF scripting, which is not
// used. Liberation is under the GPL, and Windows has fonts that stand in for it:
// PDF.js asks for the system's first.
const pdfjsAssets = shipped('pdfjs', () =>
  Object.fromEntries(
    ['cmaps', 'standard_fonts', 'wasm', 'iccs'].flatMap((folder) =>
      readdirSync(join(modules, 'pdfjs-dist', folder))
        .filter((file) => !/quickjs|liberation/i.test(file))
        .map((file) => [`${folder}/${file}`, join(modules, 'pdfjs-dist', folder, file)])
    )
  )
)

// Text recognition: the engine, for each kind of processor, and English.
const ocrAssets = shipped('ocr', () => ({
  'worker.min.js': join(modules, 'tesseract.js/dist/worker.min.js'),
  'lang/eng.traineddata.gz': join(modules, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
  ...Object.fromEntries(
    ['', '-simd', '-relaxedsimd'].map((kind) => {
      const name = `tesseract-core${kind}-lstm.wasm.js`
      return [`core/${name}`, join(modules, 'tesseract.js-core', name)]
    })
  )
}))

// A package may not ship unless THIRD-PARTY-NOTICES.md names it, and with it
// its license, which is looked over when the name is added.
const notices = (): Plugin => ({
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
})

// Everything is bundled, so that no node_modules folder ships.
const bundled = { externalizeDeps: false }

export default defineConfig(({ mode }) => {
  // The AI key the installer carries, read from .env. It goes into the main
  // process bundle only: never `define` it for the preload or renderer.
  const env = loadEnv(mode, __dirname, 'NVIDIA_')
  return {
    main: {
      define: { __NVIDIA_API_KEY__: JSON.stringify(env.NVIDIA_API_KEY ?? '') },
      plugins: [notices()],
      build: bundled
    },
    preload: { plugins: [notices()], build: bundled },
    renderer: {
      plugins: [react(), devCsp, pdfjsAssets, ocrAssets, notices()],
      worker: { format: 'es' as const, plugins: () => [notices()] }
    }
  }
})
