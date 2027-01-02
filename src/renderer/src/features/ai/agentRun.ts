// Does the changes the user approved, each through the same path as its tool, so
// that each can be undone.
import { applyEdit } from '../../doc/edit'
import { useSessions, type Session } from '../../doc/session'
import type { EditOp } from '../../edit/types'
import type { Item } from '../annotate/model'
import { applyLine, applyMarks, findSensitive, textItems } from '../protect/apply'
import { occurrences, pageText, rangeRects, textLines } from '../protect/pagetext'
import { nextId, type Mark } from '../protect/store'
import { describe, type Action } from './agent'

export type Done = { text: string; ok: boolean; why?: string }

type Options = { signal: AbortSignal; progress?: (done: number, total: number) => void }

const ARRANGES = ['delete_pages', 'duplicate_pages', 'reorder_pages', 'insert_blank']
const AUTHOR = 'AI assistant'

function current(id: string): Session {
  const session = useSessions.getState().sessions.find((s) => s.id === id)
  if (!session) throw new Error('That document is closed.')
  return session
}

const pagesOf = (session: Session, page?: number): number[] =>
  page ? [page] : Array.from({ length: session.doc.numPages }, (_, i) => i + 1)

const edit = (id: string, op: EditOp, options: Options): Promise<void> => applyEdit(id, op, options)

async function markText(id: string, action: Action & { find: string; page?: number }, options: Options): Promise<void> {
  const session = current(id)
  const items: Item[] = []
  for (const number of pagesOf(session, action.page)) {
    options.signal.throwIfAborted()
    const page = await session.doc.getPage(number)
    const text = pageText(await textItems(page))
    const quads = occurrences(text.text, action.find).flatMap(({ start, end }) => rangeRects(text, start, end))
    if (!quads.length) continue
    items.push({
      kind: action.type as 'highlight' | 'underline' | 'strikeout',
      page: number,
      turn: page.rotate as 0,
      quads,
      text: action.find,
      color: action.type === 'highlight' ? '#FACC15' : '#C2412D',
      author: AUTHOR
    })
  }
  if (!items.length) throw new Error('Those words were not found.')
  await edit(id, { type: 'annotate.add', items }, options)
}

async function replaceText(id: string, action: Action & { type: 'replace_text' }, options: Options): Promise<void> {
  let changed = 0
  for (const number of pagesOf(current(id), action.page)) {
    // The lines are read again after each change, which redraws the page.
    for (let guard = 0; guard < 20; guard++) {
      options.signal.throwIfAborted()
      const page = await current(id).doc.getPage(number)
      const line = textLines(await textItems(page)).find((l) => l.text.includes(action.find))
      if (!line) break
      const { x, y, width, size } = line
      await applyLine(
        current(id),
        {
          page: number,
          line: { x, y, width, size },
          text: line.text.split(action.find).join(action.replace),
          style: { family: 'sans', bold: false, italic: false }
        },
        options
      )
      changed++
      if (action.replace.includes(action.find)) break
    }
  }
  if (!changed) throw new Error('Those words were not found on one line of text.')
}

async function hide(id: string, actions: (Action & { type: 'hide' })[], options: Options): Promise<void> {
  const session = current(id)
  const marks: Mark[] = []
  const mark = (page: number, rect: Mark['rect'], style: Mark['kind'], text: string): void => {
    marks.push({ id: nextId(), page, rect, kind: style, color: '#1F2937', label: '', strength: 'strong', text })
  }
  for (const action of actions) {
    if (action.private_details) {
      for (const found of await findSensitive(session.doc, options)) {
        for (const rect of found.rects) mark(found.page, rect, action.style, found.value)
      }
      continue
    }
    for (const number of pagesOf(session)) {
      options.signal.throwIfAborted()
      const text = pageText(await textItems(await session.doc.getPage(number)))
      for (const { start, end } of occurrences(text.text, action.find!)) {
        for (const rect of rangeRects(text, start, end)) mark(number, rect, action.style, action.find!)
      }
    }
  }
  if (!marks.length) throw new Error('Nothing to hide was found.')
  await applyMarks(current(id), marks, true, options)
}

async function one(id: string, action: Exclude<Action, { type: 'hide' }>, options: Options): Promise<void> {
  const session = current(id)
  switch (action.type) {
    case 'rotate':
      return edit(id, { type: 'core.rotatePages', pages: action.pages, by: action.degrees }, options)
    case 'delete_pages':
      return edit(id, { type: 'organize.deletePages', pages: action.pages }, options)
    case 'duplicate_pages':
      return edit(id, { type: 'organize.duplicate', pages: action.pages }, options)
    case 'reorder_pages':
      return edit(id, { type: 'organize.reorder', order: action.order }, options)
    case 'insert_blank': {
      const like = (await session.doc.getPage(Math.max(1, action.after))).getViewport({ scale: 1 })
      // Counted from 0: the blank page takes the place after the one named.
      return edit(id, { type: 'organize.insertBlank', at: action.after, width: like.width, height: like.height }, options)
    }
    case 'replace_text':
      return replaceText(id, action, options)
    case 'highlight':
    case 'underline':
    case 'strikeout':
      return markText(id, action, options)
    case 'note': {
      const page = await session.doc.getPage(action.page)
      const [x, y] = page.getViewport({ scale: 1 }).convertToPdfPoint(24, 24)
      const note: Item = { kind: 'note', page: action.page, turn: page.rotate as 0, at: [x, y], text: action.text, color: '#FACC15', author: AUTHOR }
      return edit(id, { type: 'annotate.add', items: [note] }, options)
    }
    case 'watermark':
      return edit(
        id,
        {
          type: 'organize.watermark',
          pages: action.pages ?? pagesOf(session),
          text: action.text,
          opacity: action.faint ? 0.25 : 1,
          angle: action.position === 'center' && action.faint ? 45 : 0,
          size: action.position === 'center' ? 48 : 14,
          color: '#6B7280',
          position: action.position
        },
        options
      )
    case 'page_numbers':
      return edit(
        id,
        { type: 'organize.pageNumbers', pages: pagesOf(session), format: 'n of N', position: 'bottom-center', start: 1, size: 10, color: '#374151' },
        options
      )
  }
}

// What changes the words and marks goes first, then what hides, and last what
// moves pages, so that every page number means what it meant when proposed.
export async function runPlan(id: string, actions: Action[], options: Options): Promise<Done[]> {
  const done: Done[] = []
  const attempt = async (names: Action[], work: () => Promise<void>): Promise<void> => {
    options.signal.throwIfAborted()
    try {
      await work()
      done.push(...names.map((a) => ({ text: describe(a), ok: true })))
    } catch (error) {
      if (options.signal.aborted) throw error
      console.warn(error)
      const why = error instanceof Error ? error.message.replace(/^Error: /, '') : 'That did not work.'
      done.push(...names.map((a) => ({ text: describe(a), ok: false, why })))
    }
  }
  const hidden = actions.filter((a): a is Action & { type: 'hide' } => a.type === 'hide')
  const arranging = actions.filter((a) => ARRANGES.includes(a.type))
  for (const action of actions) {
    if (action.type !== 'hide' && !ARRANGES.includes(action.type)) {
      await attempt([action], () => one(id, action, options))
    }
  }
  if (hidden.length) await attempt(hidden, () => hide(id, hidden, options))
  for (const action of arranging) await attempt([action], () => one(id, action as Exclude<Action, { type: 'hide' }>, options))
  return done
}
