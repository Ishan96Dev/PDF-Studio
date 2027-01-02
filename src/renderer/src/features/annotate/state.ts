// What the annotate tools are set to. The panels are made again after every
// change to a document, so nothing they choose is kept inside them.
import { create } from 'zustand'
import type { SavedSignature, SignatureKind } from '../../../../shared/features/annotate'
import type { Scale } from './geometry'
import type { NewField } from './model'

export type CommentTool =
  | 'select' | 'highlight' | 'underline' | 'strikeout' | 'note' | 'textbox'
  | 'pen' | 'square' | 'circle' | 'line' | 'arrow' | 'stamp'
export type FillTool = 'select' | 'text' | 'tick' | 'cross' | 'dot' | 'date' | 'sign' | 'initials' | 'field'
export type MeasureTool = 'select' | 'distance' | 'perimeter' | 'area' | 'calibrate'

export const STAMPS = ['APPROVED', 'REJECTED', 'DRAFT', 'FINAL', 'CONFIDENTIAL', 'PAID', 'RECEIVED', 'COPY']

export type Selected = { sessionId: string; page: number; id: string }

const remembered = (key: string): string => {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

export const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value)
  } catch (error) {
    console.error(error)
  }
}

export const useAnnot = create(() => ({
  commentTool: 'select' as CommentTool,
  fillTool: 'select' as FillTool,
  measureTool: 'select' as MeasureTool,
  // Colours of content on the page, not of the app.
  markColor: '#FFD60A',
  penColor: '#C2412D',
  inkColor: '#111111',
  width: 2,
  textSize: 12,
  stampLabel: STAMPS[0],
  stampDate: null as Date | null,
  date: new Date() as Date,
  author: remembered('annotate.author'),
  // Which pages a placed item goes on.
  placeOn: 'this' as 'this' | 'all' | 'range',
  range: '',
  selected: null as Selected | null,
  fieldType: 'text' as NewField['type'],
  // Fields found but not yet made, for one state of one document.
  found: null as { sessionId: string; revision: number; fields: NewField[] } | null,
  signatures: [] as SavedSignature[],
  loaded: false,
  signatureId: '',
  initialsId: '',
  creating: null as SignatureKind | null,
  // By session.
  scales: {} as Record<string, Scale>,
  // The length in points of the line just drawn to set the scale.
  calibrating: null as number | null
}))

export async function loadSignatures(): Promise<void> {
  if (useAnnot.getState().loaded) return
  useAnnot.setState({ loaded: true })
  const saved = await window.studio.annotate.listSignatures()
  useAnnot.setState(({ signatures }) => ({ signatures: [...saved, ...signatures] }))
}

// The chosen signature or initials: the one picked, or else the first there is.
export function chosen(kind: SignatureKind): SavedSignature | undefined {
  const { signatures, signatureId, initialsId } = useAnnot.getState()
  const id = kind === 'signature' ? signatureId : initialsId
  const ofKind = signatures.filter((s) => s.kind === kind)
  return ofKind.find((s) => s.id === id) ?? ofKind[0]
}
