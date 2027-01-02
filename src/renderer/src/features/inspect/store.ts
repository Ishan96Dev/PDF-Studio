// What the inspect views keep while the user looks elsewhere.
import { create } from 'zustand'
import type { OpenedFile } from '../../../../shared/api'
import type { Session } from '../../doc/session'
import type { Difference, Pair } from './compareDocs'
import type { Finding } from './structure'

// Anything read from a document is good only for this state of it.
export const stamp = (session: Session): string => `${session.id}-${session.revision}`

export type ScanTab = 'read' | 'tidy' | 'pictures'

export const useScan = create<{ tab: ScanTab; pictures: (OpenedFile & { key: number })[] }>(() => ({
  tab: 'read',
  pictures: []
}))

let lastKey = 0

export const addPictures = (files: OpenedFile[]): void =>
  useScan.setState(({ pictures }) => ({
    tab: 'pictures',
    pictures: [...pictures, ...files.map((file) => ({ ...file, key: ++lastKey }))]
  }))

export const useCompare = create<{
  leftId: string
  rightId: string
  // Of the two documents the result was made from.
  key: string
  pairs: Pair[]
  differences: Difference[]
  view: Pair
  selected: number
}>(() => ({ leftId: '', rightId: '', key: '', pairs: [], differences: [], view: [1, 1], selected: -1 }))

export const useCheck = create<{ key: string; findings: Finding[]; selected: string }>(() => ({
  key: '',
  findings: [],
  selected: ''
}))
