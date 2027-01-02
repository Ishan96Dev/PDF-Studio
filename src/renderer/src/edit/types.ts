// What a feature adds to the edit worker. No React, no DOM.
import type { PDFDocument } from '@cantoo/pdf-lib'

// An edit to the open document: `type` names the handler, the rest is its input.
export type EditOp = { type: string; [key: string]: unknown }

export type OpContext = {
  // What opens the document being edited, if anything does.
  password?: string
  progress(done: number, total: number): void
}

// The new state of a document: its bytes and what opens them.
export type Snapshot = {
  bytes: Uint8Array
  password?: string
  // The owner password, where it is known.
  owner?: string
}

// Nothing: the document given was changed and is to be saved. A document: that
// one is saved instead. A snapshot: used as it is (to set or remove a password).
// The first two keep the file's protection.
export type EditResult = void | PDFDocument | Snapshot

export type FeatureOps = {
  // Changes to the open document, each with an undo step.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  edits?: Record<string, (doc: PDFDocument, op: any, context: OpContext) => EditResult | Promise<EditResult>>
  // Any other heavy work: merging, converting, comparing.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tasks?: Record<string, (args: any, context: OpContext) => unknown>
}
