// The work of the edit worker, apart from the worker, so that unit tests can run
// it: runEdit(bytes, op, password) and runJob(name, args).
import { PDFDocument } from '@cantoo/pdf-lib'
import { aiOps } from '../features/ai/ops'
import { annotateOps } from '../features/annotate/ops'
import { inspectOps } from '../features/inspect/ops'
import { organizeOps } from '../features/organize/ops'
import { protectOps } from '../features/protect/ops'
import { prune } from '../features/organize/core/pages'
import { coreOps } from './core'
import { openPdf, readSecurity, savePdf } from './pdf'
import { pagesOf, scrub } from './scrub'
import type { EditOp, FeatureOps, OpContext, Snapshot } from './types'

// One name, one handler: a clash is a mistake to be found at once.
function merge<K extends keyof FeatureOps>(kind: K): NonNullable<FeatureOps[K]> {
  const all: Record<string, unknown> = {}
  for (const ops of [coreOps, organizeOps, annotateOps, protectOps, inspectOps, aiOps]) {
    for (const [name, handler] of Object.entries(ops[kind] ?? {})) {
      if (Object.hasOwn(all, name)) throw new Error(`Two handlers named ${name}`)
      all[name] = handler
    }
  }
  return all as NonNullable<FeatureOps[K]>
}

const edits = merge('edits')
const tasks = merge('tasks')

const quiet: OpContext['progress'] = () => {}

export async function runEdit(
  bytes: Uint8Array,
  op: EditOp,
  password?: string,
  progress: OpContext['progress'] = quiet,
  owner?: string
): Promise<Snapshot> {
  const handler = Object.hasOwn(edits, op.type) ? edits[op.type] : undefined
  if (!handler) throw new Error(`Unknown edit: ${op.type}`)
  const security = await readSecurity(bytes)
  const doc = await openPdf(bytes, password)
  const before = pagesOf(doc)
  const result = await handler(doc, op, { password, progress })
  if (result && !(result instanceof PDFDocument)) return result
  const target = result || doc
  if (target.getPageCount() === 0) throw new Error('A PDF needs at least one page.')
  // What the edit removed leaves the file, and nothing is left pointing at it.
  await target.flush()
  scrub(target, target === doc ? before : undefined)
  prune(target)
  return {
    bytes: await savePdf(target, security, password, owner),
    password: security ? password : undefined,
    owner: security ? owner : undefined
  }
}

export async function runJob(name: string, args: unknown, progress: OpContext['progress'] = quiet): Promise<unknown> {
  const handler = Object.hasOwn(tasks, name) ? tasks[name] : undefined
  if (!handler) throw new Error(`Unknown task: ${name}`)
  return handler(args, { progress })
}
