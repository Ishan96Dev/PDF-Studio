// Makes a signature or initials: drawn, typed, or lifted from a photo.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { SignatureKind } from '../../../../shared/features/annotate'
import { Button, Checkbox, ColorPicker, Dialog, Select, Slider, Tabs, TextInput, toast } from '../../ui'
import styles from './annotate.module.css'
import { inkBounds, removeBackground } from './background'
import { useAnnot } from './state'

const INKS = ['#111111', '#1D4ED8', '#0B2E6F']
const FONTS = ['Segoe Script', 'Ink Free', 'Lucida Handwriting', 'Gabriola']
// The drawing surface, in its own pixels.
const [WIDTH, HEIGHT] = [1000, 400]
// A photo larger than this adds nothing to a signature.
const MOST = 1200

const channels = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

// The inked part of a canvas, with a little room, as a PNG. Null if blank.
async function trimmed(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  const context = canvas.getContext('2d')!
  const box = inkBounds(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
  if (!box) return null
  const pad = 8
  const out = document.createElement('canvas')
  out.width = box.w + pad * 2
  out.height = box.h + pad * 2
  out.getContext('2d')!.drawImage(canvas, box.x, box.y, box.w, box.h, pad, pad, box.w, box.h)
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
  return blob && new Uint8Array(await blob.arrayBuffer())
}

function Form({ kind }: { kind: SignatureKind }) {
  const [tab, setTab] = useState('draw')
  const [ink, setInk] = useState(INKS[0])
  const [typed, setTyped] = useState('')
  const [font, setFont] = useState(FONTS[0])
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null)
  const [threshold, setThreshold] = useState(70)
  const [keep, setKeep] = useState(true)
  const [strokes, setStrokes] = useState<[number, number][][]>([])
  const [busy, setBusy] = useState(false)
  // Held as state: a tab's canvas arrives a moment after the tab is chosen.
  const [drawn, setDrawn] = useState<HTMLCanvasElement | null>(null)
  const [written, setWritten] = useState<HTMLCanvasElement | null>(null)
  const [cleaned, setCleaned] = useState<HTMLCanvasElement | null>(null)
  const down = useRef(false)
  const close = (): void => useAnnot.setState({ creating: null })

  // The tab's canvas is drawn again whenever what it shows changes.
  useEffect(() => {
    const context = drawn?.getContext('2d', { willReadFrequently: true })
    if (!context) return
    context.clearRect(0, 0, WIDTH, HEIGHT)
    context.strokeStyle = ink
    context.lineWidth = 7
    context.lineCap = context.lineJoin = 'round'
    for (const stroke of strokes) {
      context.beginPath()
      stroke.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)))
      if (stroke.length === 1) context.lineTo(...stroke[0])
      context.stroke()
    }
  }, [drawn, strokes, ink])

  useEffect(() => {
    const context = written?.getContext('2d', { willReadFrequently: true })
    if (!context) return
    context.clearRect(0, 0, WIDTH, HEIGHT)
    context.fillStyle = ink
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    let size = 180
    context.font = `${size}px "${font}", cursive`
    const wide = context.measureText(typed).width
    if (wide > WIDTH - 80) size = (size * (WIDTH - 80)) / wide
    context.font = `${size}px "${font}", cursive`
    context.fillText(typed, WIDTH / 2, HEIGHT / 2)
  }, [written, typed, font, ink])

  useEffect(() => {
    if (!cleaned || !photo) return
    const canvas = cleaned
    const pixels = photo.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, photo.width, photo.height)
    canvas.width = photo.width
    canvas.height = photo.height
    const out = removeBackground(pixels, threshold, channels(ink))
    canvas.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(out, photo.width, photo.height), 0, 0)
  }, [cleaned, photo, threshold, ink])

  const upload = async (): Promise<void> => {
    const [file] = await window.studio.pickFiles('images')
    if (!file) return
    const bitmap = await createImageBitmap(new Blob([file.data as Uint8Array<ArrayBuffer>]))
    const fit = Math.min(1, MOST / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * fit))
    canvas.height = Math.max(1, Math.round(bitmap.height * fit))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    setPhoto(canvas)
  }

  const at = (event: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect()
    return [((event.clientX - box.left) * WIDTH) / box.width, ((event.clientY - box.top) * HEIGHT) / box.height]
  }

  const save = async (): Promise<void> => {
    const canvas = { draw: drawn, type: written, upload: cleaned }[tab as 'draw']
    const png = canvas && (tab !== 'upload' || photo) ? await trimmed(canvas) : null
    if (!png) return toast('There is nothing to save yet.', 'error')
    const name = tab === 'type' ? typed.trim().slice(0, 100) : ''
    const made = keep
      ? await window.studio.annotate.saveSignature({ png, kind, name })
      : { id: `unsaved-${Date.now()}`, png, kind, name }
    useAnnot.setState(({ signatures }) => ({
      signatures: [...signatures, made],
      creating: null,
      ...(kind === 'signature'
        ? { signatureId: made.id, fillTool: 'sign' as const }
        : { initialsId: made.id, fillTool: 'initials' as const })
    }))
  }

  const label = kind === 'signature' ? 'signature' : 'initials'

  return (
    <Dialog
      open
      onClose={close}
      title={kind === 'signature' ? 'New signature' : 'New initials'}
      actions={
        <>
          <Button label="Cancel" onClick={close} />
          <Button
            variant="primary"
            label={`Use ${label}`}
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void save()
                .catch((error) => toast((error as Error).message, 'error'))
                .finally(() => setBusy(false))
            }}
          />
        </>
      }
    >
      <div className={styles.stack}>
        <Tabs
          label="How to make it"
          value={tab}
          onChange={setTab}
          tabs={[
            {
              value: 'draw',
              label: 'Draw',
              content: (
                <div className={styles.tabBody}>
                  <canvas
                    ref={setDrawn}
                    className={styles.pad}
                    data-draw
                    width={WIDTH}
                    height={HEIGHT}
                    role="img"
                    aria-label={`Draw your ${label} here`}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return
                      down.current = true
                      e.currentTarget.setPointerCapture(e.pointerId)
                      const point = at(e)
                      setStrokes((s) => [...s, [point]])
                    }}
                    onPointerMove={(e) => {
                      if (!down.current) return
                      const point = at(e)
                      setStrokes((s) => [...s.slice(0, -1), [...s[s.length - 1], point]])
                    }}
                    onPointerUp={() => (down.current = false)}
                    onPointerCancel={() => (down.current = false)}
                  />
                  <Button label="Clear" onClick={() => setStrokes([])} />
                </div>
              )
            },
            {
              value: 'type',
              label: 'Type',
              content: (
                <div className={styles.tabBody}>
                  <div className={styles.pair}>
                    <TextInput label={kind === 'signature' ? 'Your name' : 'Your initials'} value={typed} onChange={setTyped} />
                    <Select label="Style" value={font} onChange={setFont} options={FONTS.map((f) => ({ value: f, label: f }))} />
                  </div>
                  <canvas ref={setWritten} className={styles.pad} width={WIDTH} height={HEIGHT} role="img" aria-label="Preview" />
                </div>
              )
            },
            {
              value: 'upload',
              label: 'Photo',
              content: (
                <div className={styles.tabBody}>
                  <Button
                    label={photo ? 'Choose another photo' : 'Choose a photo'}
                    onClick={() => void upload().catch(() => toast("That picture couldn't be read.", 'error'))}
                  />
                  {photo && (
                    <>
                      <canvas ref={setCleaned} className={styles.pad} role="img" aria-label="Preview without the background" />
                      <Slider label="Threshold" min={20} max={100} value={threshold} onChange={setThreshold} />
                    </>
                  )}
                  <p className={styles.hint}>The background is removed on this computer.</p>
                </div>
              )
            }
          ]}
        />
        <ColorPicker label="Ink" value={ink} swatches={INKS} onChange={setInk} />
        <Checkbox label="Save for next time, encrypted on this PC" checked={keep} onChange={setKeep} />
      </div>
    </Dialog>
  )
}

export function SignatureDialog() {
  const kind = useAnnot((s) => s.creating)
  return kind && <Form key={kind} kind={kind} />
}
