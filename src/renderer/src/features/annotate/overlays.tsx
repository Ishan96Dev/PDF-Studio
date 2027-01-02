// What the three tasks draw over each page.
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Session } from '../../doc/session'
import { toast } from '../../ui'
import type { PageOverlayProps, PdfRect } from '../overlay'
import { add, change, dateText, place, pngSize, textPicture } from './actions'
import styles from './annotate.module.css'
import { Draw, type Shape } from './Draw'
import { FormLayer } from './FormLayer'
import {
  asTurn,
  boundsOf,
  boxAt,
  distance,
  formatMeasure,
  mergeLineRects,
  pathLength,
  polygonArea,
  step,
  type Point,
  type Turn
} from './geometry'
import type { Item } from './model'
import { Selection } from './Selection'
import { chosen, useAnnot, type CommentTool } from './state'
import { TextEditor } from './TextEditor'

// Each page on show can say what of it is selected.
const selections = new Map<number, () => { turn: Turn; quads: PdfRect[] }>()

const MARKUP: CommentTool[] = ['highlight', 'underline', 'strikeout']
export const isMarkup = (tool: CommentTool): tool is 'highlight' | 'underline' | 'strikeout' => MARKUP.includes(tool)

// Marks the selected text, on however many pages it runs. False if none is selected.
export function markSelection(session: Session, kind: 'highlight' | 'underline' | 'strikeout'): boolean {
  const { markColor, penColor, author } = useAnnot.getState()
  const color = kind === 'highlight' ? markColor : penColor
  const text = window.getSelection()?.toString() ?? ''
  const items: Item[] = []
  for (const [page, read] of [...selections].sort(([a], [b]) => a - b)) {
    const { turn, quads } = read()
    if (quads.length) items.push({ kind, page, color, author, turn, quads, text: items.length ? undefined : text })
  }
  if (!items.length) return false
  window.getSelection()?.removeAllRanges()
  void add(session, items)
  return true
}

export function CommentOverlay(props: PageOverlayProps) {
  const { session, page, scale, toPdf, rotation } = props
  const tool = useAnnot((s) => s.commentTool)
  const penColor = useAnnot((s) => s.penColor)
  const markColor = useAnnot((s) => s.markColor)
  const textSize = useAnnot((s) => s.textSize)
  const [editing, setEditing] = useState<Point | null>(null)
  const latest = useRef(props)
  latest.current = props
  const turn = asTurn(rotation)

  useEffect(() => {
    const read = () => {
      const now = latest.current
      const lines = mergeLineRects(now.selectionRects().map(now.toViewRect))
      // The text reads as the page is turned, not as the view is.
      return { turn: asTurn(now.rotation - now.session.rotation), quads: lines.map(now.toPdfRect) }
    }
    selections.set(page, read)
    return () => void selections.delete(page)
  }, [page])

  const common = () => ({ page, author: useAnnot.getState().author })

  const done = (points: Point[]): void => {
    const pdf = points.map(([x, y]) => toPdf(x, y))
    const { width, stampLabel, stampDate } = useAnnot.getState()
    const pen = { ...common(), color: penColor, width }
    if (tool === 'pen') void add(session, [{ ...pen, kind: 'ink', paths: [pdf] }])
    else if (tool === 'line' || tool === 'arrow') void add(session, [{ ...pen, kind: tool, from: pdf[0], to: pdf[1] }])
    else if (tool === 'square' || tool === 'circle') {
      void add(session, [{ ...pen, kind: tool, rect: boundsOf(pdf) }])
    } else if (tool === 'stamp') {
      // Centred, near enough, on the click.
      const at = step(pdf[0], -60, -18, turn)
      const date = stampDate ? dateText(stampDate) : undefined
      void add(session, [{ ...common(), color: penColor, kind: 'stamp', turn, at, label: stampLabel, date }])
    } else if (!editing) setEditing(points[0])
  }

  const write = async (text: string | null): Promise<void> => {
    const at = editing && toPdf(...editing)
    setEditing(null)
    if (!text || !at) return
    if (tool === 'note') await add(session, [{ ...common(), color: markColor, kind: 'note', turn, at, text }])
    else {
      const image = await textPicture(text, textSize, penColor)
      await add(session, [{ ...common(), color: penColor, kind: 'textbox', turn, at, text, size: textSize, image }])
    }
  }

  const SHAPES: Partial<Record<CommentTool, Shape>> = {
    pen: 'pen',
    line: 'drag-line',
    arrow: 'drag-line',
    square: 'drag-box',
    circle: 'drag-oval',
    note: 'click',
    textbox: 'click',
    stamp: 'click'
  }
  const shape = SHAPES[tool]

  return (
    <div className={styles.layer}>
      {tool === 'select' && <Selection {...props} />}
      {shape && <Draw key={tool} shape={shape} onDone={done} />}
      {editing && (
        <TextEditor
          sessionId={session.id}
          at={editing}
          page={props}
          note={tool === 'note'}
          size={textSize * scale}
          color={penColor}
          onDone={(text) => write(text).catch((error) => toast((error as Error).message, 'error'))}
        />
      )}
    </div>
  )
}

export function FillOverlay(props: PageOverlayProps) {
  const { session, page, scale, toPdf, toViewRect, rotation } = props
  const tool = useAnnot((s) => s.fillTool)
  const color = useAnnot((s) => s.inkColor)
  const textSize = useAnnot((s) => s.textSize)
  const found = useAnnot((s) => s.found)
  const [editing, setEditing] = useState<Point | null>(null)
  const turn = asTurn(rotation)
  const candidates =
    found?.sessionId === session.id && found.revision === session.revision
      ? found.fields.filter((field) => field.page === page)
      : []

  const done = (points: Point[]): void => {
    const pdf = points.map(([x, y]) => toPdf(x, y))
    const state = useAnnot.getState()
    if (tool === 'text') {
      if (!editing) setEditing(points[0])
    } else if (tool === 'field') {
      const type = state.fieldType
      void change(session, 'Adding a field', {
        type: 'annotate.addFields',
        fields: [{ page, rect: boundsOf(pdf), type, turn }]
      })
    } else if (tool === 'tick' || tool === 'cross' || tool === 'dot') {
      const side = textSize * 1.2
      const rect = boxAt(step(pdf[0], -side / 2, -side / 2, turn), side, side, turn)
      void place(session, { kind: 'mark', page, color, turn, mark: tool, rect })
    } else if (tool === 'date') {
      const at = step(pdf[0], -2, -textSize * 0.8, turn)
      const text = dateText(state.date)
      void place(session, { kind: 'textbox', page, color, turn, at, text, size: textSize, fill: true })
    } else if (tool === 'sign' || tool === 'initials') {
      const kind = tool === 'sign' ? 'signature' : 'initials'
      const signature = chosen(kind)
      if (!signature) return void useAnnot.setState({ creating: kind })
      const [pw, ph] = pngSize(signature.png)
      // No wider than this, no taller than that, in points.
      const [most, tall] = kind === 'signature' ? [160, 60] : [56, 40]
      const fit = Math.min(most / pw, tall / ph)
      const [w, h] = [pw * fit, ph * fit]
      const rect = boxAt(step(pdf[0], -w / 2, -h / 2, turn), w, h, turn)
      void place(session, { kind: 'image', page, color, turn, rect, png: signature.png, subject: kind })
    }
  }

  const write = async (text: string | null): Promise<void> => {
    const at = editing && toPdf(...editing)
    setEditing(null)
    if (!text || !at) return
    const image = await textPicture(text, textSize, color)
    await place(session, { kind: 'textbox', page, color, turn, at, text, size: textSize, image, fill: true })
  }

  const drop = (index: number): void => {
    if (!found) return
    const gone = candidates[index]
    useAnnot.setState({ found: { ...found, fields: found.fields.filter((field) => field !== gone) } })
  }

  return (
    <div className={styles.layer}>
      {tool === 'select' && (
        <>
          <Selection {...props} />
          <FormLayer {...props} />
        </>
      )}
      {tool !== 'select' && <Draw key={tool} shape={tool === 'field' ? 'drag-box' : 'click'} onDone={done} />}
      {candidates.map((field, i) => {
        const box = toViewRect(field.rect)
        return (
          <div key={`${field.rect.x} ${field.rect.y}`}>
            <div className={styles.candidate} style={box} data-candidate={field.type} />
            <button
              type="button"
              className={styles.remove}
              style={{ left: box.left + box.width, top: box.top }}
              aria-label={`Remove found field ${i + 1} on page ${page}`}
              onClick={() => drop(i)}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        )
      })}
      {editing && (
        <TextEditor
          sessionId={session.id}
          at={editing}
          page={props}
          size={textSize * scale}
          color={color}
          onDone={(text) => write(text).catch((error) => toast((error as Error).message, 'error'))}
        />
      )}
    </div>
  )
}

export function MeasureOverlay(props: PageOverlayProps) {
  const { session, page, toPdf, rotation } = props
  const tool = useAnnot((s) => s.measureTool)
  const color = useAnnot((s) => s.penColor)

  const done = (points: Point[]): void => {
    const pdf = points.map(([x, y]) => toPdf(x, y))
    // Read now, in case the scale was set a moment ago.
    const scale = useAnnot.getState().scales[session.id] ?? null
    if (tool === 'calibrate') return void useAnnot.setState({ calibrating: distance(pdf[0], pdf[1]) })
    if (tool === 'select') return
    const value =
      tool === 'area' ? polygonArea(pdf) : tool === 'distance' ? distance(pdf[0], pdf[1]) : pathLength(pdf)
    const label = formatMeasure(tool, value, scale)
    void add(session, [
      { kind: 'measure', page, color, turn: asTurn(rotation), shape: tool, points: pdf, label, width: 1 }
    ])
  }

  return (
    <div className={styles.layer}>
      {tool === 'select' && <Selection {...props} />}
      {tool !== 'select' && (
        <Draw
          key={tool}
          shape="points"
          closed={tool === 'area'}
          most={tool === 'distance' || tool === 'calibrate' ? 2 : undefined}
          onDone={done}
        />
      )}
    </div>
  )
}
