// What the Protect and Edit tasks are in the middle of. Nothing here is saved.
import { create } from 'zustand'
import type { PdfRect } from '../overlay'
import type { Strength } from './coarsen'
import type { Family } from './editops'
import type { TextLine } from './pagetext'

export type MarkKind = 'redact' | 'mask' | 'blur' | 'pixelate'
export type Pattern = 'solid' | 'stripes'

export type Mark = {
  id: number
  page: number
  rect: PdfRect
  kind: MarkKind
  color: string
  label: string
  // For blur and pixelate.
  strength?: Strength
  // For a mask.
  pattern?: Pattern
  // The words under it, if they are already known.
  text?: string
}

export type Suggestion = { id: number; page: number; kind: string; value: string; rects: PdfRect[]; chosen: boolean }

let last = 0
export const nextId = (): number => ++last

type Protect = {
  // The document and revision the marks belong to.
  key: string
  marks: Mark[]
  suggestions: Suggestion[] | null
  kind: MarkKind
  color: string
  label: string
  strength: Strength
  pattern: Pattern
  // Dragging marks an area; otherwise text can be selected.
  drawing: boolean
  others: boolean
}

export const useProtect = create<Protect>(() => ({
  key: '',
  marks: [],
  suggestions: null,
  kind: 'redact',
  color: '#1F2937',
  label: '',
  strength: 'medium',
  pattern: 'solid',
  drawing: true,
  others: true
}))

export const keyOf = (session: { id: string; revision: number }): string => `${session.id}:${session.revision}`

// Marks of another document, or of this one before it changed, are dropped.
export function adopt(key: string): void {
  if (useProtect.getState().key !== key) useProtect.setState({ key, marks: [], suggestions: null })
}

export function addMarks(page: number, rects: PdfRect[], text?: string): void {
  const { kind, color, label, strength, pattern } = useProtect.getState()
  useProtect.setState(({ marks }) => ({
    marks: [...marks, ...rects.map((rect) => ({ id: nextId(), page, rect, kind, color, label, strength, pattern, text }))]
  }))
}

// Each page on show offers its selected text.
export const selections = new Map<number, () => PdfRect[]>()

export type SecurityDialog = 'password' | 'unlock' | 'metadata' | 'sign' | 'signatures' | 'stamp'

export const useDialog = create<{ open: SecurityDialog | null }>(() => ({ open: null }))

export type EditMode = 'text' | 'image' | 'line' | 'pictures' | 'link'

type Editing = {
  mode: EditMode
  text: string
  size: number
  color: string
  family: Family
  bold: boolean
  italic: boolean
  // A picture waiting to be placed.
  image: { name: string; bytes: Uint8Array; ratio: number } | null
  line: (TextLine & { page: number; family: Family; bold: boolean; italic: boolean; draft: string }) | null
  picture: { page: number; index: number } | null
  // A box drawn for a new link, or an existing link chosen.
  link: { page: number; rect: PdfRect; index?: number; target?: string } | null
  url: string
}

export const useEdit = create<Editing>(() => ({
  mode: 'text',
  text: '',
  size: 12,
  color: '#000000',
  family: 'sans',
  bold: false,
  italic: false,
  image: null,
  line: null,
  picture: null,
  link: null,
  url: ''
}))
