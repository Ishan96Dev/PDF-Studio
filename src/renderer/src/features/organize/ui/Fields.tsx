// The choices of a watermark and of page numbers, used by their dialogs and by batch.
import { ImagePlus, X } from 'lucide-react'
import { Button, ColorPicker, NumberInput, Select, Slider, TextInput, toast } from '../../../ui'
import type { Corner, NumberFormat, WatermarkPosition } from '../core/stamp'
import { usablePicture } from '../render'
import styles from './organize.module.css'

// Inks for the file, not colours of the interface.
const INKS = ['#C2412D', '#2B2A28', '#6B6862', '#0F766E', '#6D4BC4', '#1D4ED8']

export type WatermarkChoice = {
  text: string
  picture?: { name: string; bytes: Uint8Array }
  // Per cent.
  opacity: number
  angle: number
  size: number
  width: number
  color: string
  position: WatermarkPosition
}

export const WATERMARK: WatermarkChoice = {
  text: 'CONFIDENTIAL',
  opacity: 30,
  angle: 45,
  size: 60,
  width: 40,
  color: INKS[0],
  position: 'center'
}

export const watermarkOp = (choice: WatermarkChoice, pages: number[]) => ({
  type: 'organize.watermark',
  pages,
  text: choice.picture ? undefined : choice.text,
  image: choice.picture?.bytes,
  opacity: choice.opacity / 100,
  angle: choice.angle,
  size: choice.picture ? choice.width : choice.size,
  color: choice.color,
  position: choice.position
})

export function WatermarkFields({ value, onChange }: { value: WatermarkChoice; onChange: (v: WatermarkChoice) => void }) {
  const set = (changes: Partial<WatermarkChoice>): void => onChange({ ...value, ...changes })

  async function choosePicture(): Promise<void> {
    const [file] = await window.studio.pickFiles('images')
    if (file) set({ picture: await usablePicture(file.name, file.data) })
  }

  return (
    <>
      {value.picture ? (
        <div className={styles.item}>
          <span className={styles.name}>{value.picture.name}</span>
          <Button variant="ghost" label="Use text" icon={<X />} onClick={() => set({ picture: undefined })} />
        </div>
      ) : (
        <TextInput label="Text" value={value.text} onChange={(text) => set({ text })} />
      )}
      {!value.picture && (
        <div>
          <Button label="Use a picture" icon={<ImagePlus />} onClick={() => void choosePicture().catch((e) => toast(e.message, 'error'))} />
        </div>
      )}
      <div className={styles.row}>
        <Select
          label="Place"
          value={value.position}
          onChange={(position) => set({ position: position as WatermarkPosition })}
          options={[
            { value: 'center', label: 'Middle' },
            { value: 'top', label: 'Top' },
            { value: 'bottom', label: 'Bottom' },
            { value: 'tile', label: 'Repeated' }
          ]}
        />
        {value.picture ? (
          <NumberInput label="Width (% of page)" value={value.width} onChange={(width) => set({ width })} min={5} max={100} step={5} />
        ) : (
          <NumberInput label="Text size" value={value.size} onChange={(size) => set({ size })} min={6} max={400} step={2} />
        )}
      </div>
      <Slider label="Opacity (%)" value={value.opacity} onChange={(opacity) => set({ opacity })} min={5} max={100} />
      <Slider label="Angle" value={value.angle} onChange={(angle) => set({ angle })} min={-90} max={90} />
      {!value.picture && <ColorPicker label="Colour" value={value.color} onChange={(color) => set({ color })} swatches={INKS} />}
    </>
  )
}

export type NumbersChoice = { format: NumberFormat; position: Corner; start: number; size: number; color: string }

export const NUMBERS: NumbersChoice = { format: 'n', position: 'bottom-center', start: 1, size: 11, color: INKS[1] }

export const numbersOp = (choice: NumbersChoice, pages: number[]) => ({ type: 'organize.pageNumbers', pages, ...choice })

export function NumbersFields({ value, onChange }: { value: NumbersChoice; onChange: (v: NumbersChoice) => void }) {
  const set = (changes: Partial<NumbersChoice>): void => onChange({ ...value, ...changes })
  return (
    <>
      <div className={styles.row}>
        <Select
          label="Style"
          value={value.format}
          onChange={(format) => set({ format: format as NumberFormat })}
          options={[
            { value: 'n', label: '1' },
            { value: 'page n', label: 'Page 1' },
            { value: 'n of N', label: '1 of 9' }
          ]}
        />
        <Select
          label="Place"
          value={value.position}
          onChange={(position) => set({ position: position as Corner })}
          options={[
            { value: 'bottom-left', label: 'Bottom left' },
            { value: 'bottom-center', label: 'Bottom middle' },
            { value: 'bottom-right', label: 'Bottom right' },
            { value: 'top-left', label: 'Top left' },
            { value: 'top-center', label: 'Top middle' },
            { value: 'top-right', label: 'Top right' }
          ]}
        />
      </div>
      <div className={styles.row}>
        <NumberInput label="Start at" value={value.start} onChange={(start) => set({ start })} min={0} max={100000} />
        <NumberInput label="Text size" value={value.size} onChange={(size) => set({ size })} min={6} max={72} />
      </div>
      <ColorPicker label="Colour" value={value.color} onChange={(color) => set({ color })} swatches={INKS} />
    </>
  )
}
