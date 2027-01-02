// Draws the icon and the installer's pictures, which are original to this project.
// Run with: npx electron build/make-art.cjs
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

// Runs in the page. The mark: a sheet with a folded corner on a coral tile.
const paint = () => {
  const coral = '#C2412D'
  const ink = '#2B2A28'

  // Drawn on a 256 grid and scaled, with fewer details where there is no room.
  const mark = (c, x, y, size) => {
    c.save()
    c.translate(x, y)
    c.scale(size / 256, size / 256)
    const tile = c.createLinearGradient(0, 0, 256, 256)
    tile.addColorStop(0, '#D7533D')
    tile.addColorStop(1, '#A93321')
    c.fillStyle = tile
    c.beginPath()
    c.roundRect(8, 8, 240, 240, 56)
    c.fill()

    c.fillStyle = '#FFFFFF'
    c.beginPath()
    c.moveTo(80, 48)
    c.lineTo(148, 48)
    c.lineTo(196, 96)
    c.lineTo(196, 194)
    c.arcTo(196, 208, 182, 208, 14)
    c.lineTo(80, 208)
    c.arcTo(66, 208, 66, 194, 14)
    c.lineTo(66, 62)
    c.arcTo(66, 48, 80, 48, 14)
    c.fill()

    c.fillStyle = '#F4BDB2'
    c.beginPath()
    c.moveTo(148, 48)
    c.lineTo(196, 96)
    c.lineTo(160, 96)
    c.arcTo(148, 96, 148, 84, 12)
    c.fill()

    c.fillStyle = coral
    const lines = size < 32 ? [[90, 122, 80, 24], [90, 164, 80, 24]] : [[90, 118, 82, 14], [90, 146, 82, 14], [90, 174, 52, 14]]
    for (const [lx, ly, w, h] of lines) {
      c.beginPath()
      c.roundRect(lx, ly, w, h, h / 2)
      c.fill()
    }
    c.restore()
  }

  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')
  const pixels = (c) => {
    const { data } = c.getImageData(0, 0, c.canvas.width, c.canvas.height)
    return btoa(Array.from(data, (v) => String.fromCharCode(v)).join(''))
  }

  const icons = [16, 20, 24, 32, 40, 48, 64, 128, 256].map((size) => {
    const c = canvas(size, size)
    mark(c, 0, 0, size)
    return { size, rgba: pixels(c), png: c.canvas.toDataURL('image/png').split(',')[1] }
  })

  // Beside the first and last pages.
  const side = canvas(164, 314)
  side.fillStyle = '#FAF7F2'
  side.fillRect(0, 0, 164, 314)
  mark(side, 50, 72, 64)
  side.textAlign = 'center'
  side.fillStyle = ink
  side.font = '600 19px "Segoe UI"'
  side.fillText('PDF Studio', 82, 166)
  side.fillStyle = '#6B6760'
  side.font = '12px "Segoe UI"'
  side.fillText('Your documents stay', 82, 190)
  side.fillText('on this computer.', 82, 207)
  side.fillStyle = coral
  side.fillRect(0, 308, 164, 6)

  // At the top of the pages between; the window behind it is white.
  const header = canvas(150, 57)
  header.fillStyle = '#FFFFFF'
  header.fillRect(0, 0, 150, 57)
  mark(header, 101, 8, 41)

  return {
    icons,
    bitmaps: [
      { name: 'installerSidebar.bmp', w: 164, h: 314, rgba: pixels(side) },
      { name: 'installerHeader.bmp', w: 150, h: 57, rgba: pixels(header) }
    ]
  }
}

// Rows bottom up in blue, green, red (and alpha), as Windows bitmaps keep them.
function rows(rgba, w, h, channels) {
  const stride = Math.ceil((w * channels) / 4) * 4
  const out = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = ((h - 1 - y) * w + x) * 4
      const to = y * stride + x * channels
      out[to] = rgba[from + 2]
      out[to + 1] = rgba[from + 1]
      out[to + 2] = rgba[from]
      if (channels === 4) out[to + 3] = rgba[from + 3]
    }
  }
  return out
}

function infoHeader(w, h, bits) {
  const head = Buffer.alloc(40)
  head.writeUInt32LE(40, 0)
  head.writeInt32LE(w, 4)
  head.writeInt32LE(h, 8)
  head.writeUInt16LE(1, 12)
  head.writeUInt16LE(bits, 14)
  return head
}

function bmp({ w, h, rgba }) {
  const body = rows(Buffer.from(rgba, 'base64'), w, h, 3)
  const file = Buffer.alloc(14)
  file.write('BM')
  file.writeUInt32LE(54 + body.length, 2)
  file.writeUInt32LE(54, 10)
  return Buffer.concat([file, infoHeader(w, h, 24), body])
}

// Small sizes as bitmaps, which every tool reads; the largest as PNG.
function ico(icons) {
  const images = icons.map(({ size, rgba, png }) => {
    if (size === 256) return Buffer.from(png, 'base64')
    const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size)
    return Buffer.concat([infoHeader(size, size * 2, 32), rows(Buffer.from(rgba, 'base64'), size, size, 4), mask])
  })
  const head = Buffer.alloc(6 + 16 * icons.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(icons.length, 4)
  let offset = head.length
  icons.forEach(({ size }, i) => {
    const at = 6 + 16 * i
    head[at] = size % 256
    head[at + 1] = size % 256
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(images[i].length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += images[i].length
  })
  return Buffer.concat([head, ...images])
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false })
  await window.loadURL('data:text/html,<meta charset="utf-8">')
  const { icons, bitmaps } = await window.webContents.executeJavaScript(`(${paint})()`)
  if (icons.length !== ICON_SIZES.length) throw new Error('Missing sizes')
  writeFileSync(join(__dirname, 'icon.ico'), ico(icons))
  for (const picture of bitmaps) writeFileSync(join(__dirname, picture.name), bmp(picture))
  app.quit()
})
