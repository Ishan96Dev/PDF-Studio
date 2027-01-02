// A chosen picture as PNG or JPEG, which is what a PDF can hold.
import type { OpenedFile } from '../../../../shared/api'

export async function asPngOrJpeg(file: OpenedFile): Promise<{ bytes: Uint8Array; ratio: number }> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(file.data)])).catch(() => {
    throw new Error(`${file.name} is not a picture that can be read.`)
  })
  const ratio = bitmap.width / bitmap.height
  const head = file.data
  const plain = (head[0] === 0x89 && head[1] === 0x50) || (head[0] === 0xff && head[1] === 0xd8)
  if (plain) return { bytes: head, ratio }
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error(`${file.name} could not be converted.`)
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ratio }
}
