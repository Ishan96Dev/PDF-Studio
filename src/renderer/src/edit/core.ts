// Edits that belong to no one area.
import { degrees } from '@cantoo/pdf-lib'
import { analyse } from './passwords'
import type { FeatureOps } from './types'

export const coreOps: FeatureOps = {
  tasks: {
    'core.analyse': ({ bytes, password }: { bytes: Uint8Array; password?: string }) => analyse(bytes, password)
  },
  edits: {
    // Pages are numbered from 1; `by` is a quarter turn or more, clockwise.
    'core.rotatePages': (doc, { pages, by }: { pages: number[]; by: 90 | 180 | 270 }) => {
      for (const number of pages) {
        const page = doc.getPage(number - 1)
        page.setRotation(degrees((page.getRotation().angle + by) % 360))
      }
    }
  }
}
