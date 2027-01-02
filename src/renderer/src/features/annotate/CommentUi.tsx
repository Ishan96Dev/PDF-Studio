// The Comment task: its toolbar, and the panel with settings and the comments.
import {
  ArrowUpRight,
  Circle,
  Highlighter,
  Minus,
  MousePointer2,
  PenLine,
  Square,
  Stamp,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDraftSlot } from '../../doc/drafts'
import { useSessions, type Session } from '../../doc/session'
import { parsePageRange } from '../../read/pageRange'
import { Button, ColorPicker, DatePicker, IconButton, NumberInput, Select, Slider, TextInput, toast } from '../../ui'
import { scrollToPage } from '../../view/state'
import { Toolbar, ToolGroup } from '../Toolbar'
import { change } from './actions'
import styles from './annotate.module.css'
import { useAllComments, type Found } from './list'
import { isMarkup, markSelection } from './overlays'
import { changeable, NAMES, remove } from './Selection'
import { remember, STAMPS, useAnnot, type CommentTool } from './state'

const GROUPS: [string, [CommentTool, string, LucideIcon][]][] = [
  ['Select', [['select', 'Select comments', MousePointer2]]],
  [
    'Markup',
    [
      ['highlight', 'Highlight', Highlighter],
      ['underline', 'Underline', Underline],
      ['strikeout', 'Strikethrough', Strikethrough]
    ]
  ],
  [
    'Write',
    [
      ['note', 'Note', StickyNote],
      ['textbox', 'Text box', Type],
      ['pen', 'Pen', PenLine],
      ['stamp', 'Stamp', Stamp]
    ]
  ],
  [
    'Shapes',
    [
      ['square', 'Rectangle', Square],
      ['circle', 'Ellipse', Circle],
      ['line', 'Line', Minus],
      ['arrow', 'Arrow', ArrowUpRight]
    ]
  ]
]

export function CommentToolbar({ session }: { session: Session }) {
  const tool = useAnnot((s) => s.commentTool)

  // With a markup tool, selecting text is enough.
  useEffect(() => {
    if (!isMarkup(tool)) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onUp = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-page]')) return
      // The selection is settled a moment after the button lifts.
      timer = setTimeout(() => {
        const current = useSessions.getState().sessions.find((s) => s.id === session.id)
        if (current) markSelection(current, tool)
      })
    }
    document.addEventListener('pointerup', onUp)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerup', onUp)
    }
  }, [tool, session.id])

  const choose = (next: CommentTool): void => {
    useAnnot.setState({ selected: null })
    // Text already selected is marked at once.
    if (isMarkup(next) && markSelection(session, next)) return
    useAnnot.setState({ commentTool: next })
  }

  return (
    <Toolbar label="Comment">
      {GROUPS.map(([group, tools]) => (
        <ToolGroup key={group} label={group}>
          {tools.map(([id, label, Icon]) => (
            <IconButton
              key={id}
              label={label}
              icon={<Icon />}
              pressed={tool === id}
              // The selection is to be marked, not cleared.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(id)}
            />
          ))}
        </ToolGroup>
      ))}
    </Toolbar>
  )
}

const HINTS: Partial<Record<CommentTool, string>> = {
  select: 'Click a comment to move, size or delete it.',
  highlight: 'Select text on the page to highlight it.',
  underline: 'Select text on the page to underline it.',
  strikeout: 'Select text on the page to strike it through.',
  note: 'Click where the note belongs.',
  textbox: 'Click where the text should start. Shift+Enter starts a new line.',
  pen: 'Draw with the mouse or a pen.',
  stamp: 'Click to place the stamp.',
  square: 'Drag to draw a rectangle.',
  circle: 'Drag to draw an ellipse.',
  line: 'Drag from one end to the other.',
  arrow: 'Drag from the tail to the tip.'
}

const MARK_COLORS = ['#FFD60A', '#7EE081', '#7CC7FF', '#FF9EC4']
const PEN_COLORS = ['#C2412D', '#1D4ED8', '#1B7A46', '#111111']

function Settings() {
  const { commentTool: tool, markColor, penColor, width, textSize, stampLabel, stampDate } = useAnnot()
  const pens = ['pen', 'square', 'circle', 'line', 'arrow']
  const usesMark = tool === 'highlight' || tool === 'note'
  return (
    <>
      <p className={styles.hint}>{HINTS[tool]}</p>
      {tool !== 'select' &&
        (usesMark ? (
          <ColorPicker
            label="Colour"
            value={markColor}
            swatches={MARK_COLORS}
            onChange={(markColor) => useAnnot.setState({ markColor })}
          />
        ) : (
          <ColorPicker
            label="Colour"
            value={penColor}
            swatches={PEN_COLORS}
            onChange={(penColor) => useAnnot.setState({ penColor })}
          />
        ))}
      {pens.includes(tool) && (
        <Slider label="Line width" min={1} max={12} value={width} onChange={(width) => useAnnot.setState({ width })} />
      )}
      {tool === 'textbox' && (
        <NumberInput
          label="Text size"
          min={6}
          max={72}
          value={textSize}
          onChange={(textSize) => useAnnot.setState({ textSize })}
        />
      )}
      {tool === 'stamp' && (
        <>
          <Select
            label="Stamp"
            value={stampLabel}
            options={STAMPS.map((s) => ({ value: s, label: s }))}
            onChange={(stampLabel) => useAnnot.setState({ stampLabel })}
          />
          <DatePicker label="Date on stamp" value={stampDate} onChange={(stampDate) => useAnnot.setState({ stampDate })} />
        </>
      )}
    </>
  )
}

// Places a stamp or a text box on other pages too.
export function CopyToPages({ session, item }: { session: Session; item: { page: number; id: string } }) {
  const [range, setRange] = useState('')
  const copy = (all: boolean): void => {
    const pages = parsePageRange(all ? '' : range, session.doc.numPages)
    if (!pages || (!all && !range.trim())) {
      return toast(`Enter pages between 1 and ${session.doc.numPages}, such as 1-3, 5.`, 'error')
    }
    void change(session, 'Copying', { type: 'annotate.copy', page: item.page, id: item.id, pages })
  }
  return (
    <div className={styles.stack}>
      <TextInput label="Copy to pages" value={range} onChange={setRange} />
      <div className={styles.row}>
        <Button label="Copy" onClick={() => copy(false)} />
        <Button label="All pages" onClick={() => copy(true)} />
      </div>
    </div>
  )
}

function Comment({ session, item, replies }: { session: Session; item: Found; replies: Found[] }) {
  const selected = useAnnot((s) => s.selected)
  const [reply, setReply] = useState<string | null>(null)
  const chosen = selected?.sessionId === session.id && selected.page === item.page && selected.id === item.id
  const name = NAMES[item.subtype] ?? item.subtype

  const show = (): void => {
    scrollToPage(session.id, item.page)
    useAnnot.setState({ commentTool: 'select', selected: { sessionId: session.id, page: item.page, id: item.id } })
  }
  const draft = useDraftSlot(session.id, { onUnmount: false })
  const post = (text: string): Promise<boolean> => {
    setReply(null)
    const { author } = useAnnot.getState()
    return change(session, 'Replying', { type: 'annotate.reply', page: item.page, id: item.id, text, author })
  }
  const type = (value: string | null): void => {
    setReply(value)
    const text = value?.trim()
    if (text) draft.keep(() => post(text))
    else draft.drop()
  }
  const send = (): void => void draft.finish()

  return (
    <li className={styles.card} data-selected={chosen || undefined}>
      <div className={styles.cardHead}>
        <button type="button" className={styles.goto} onClick={show}>
          {name}, page {item.page}
        </button>
        {changeable(item.id) && (
          <IconButton label={`Delete ${name.toLowerCase()}`} icon={<Trash2 />} onClick={() => void remove(session, item)} />
        )}
      </div>
      {(item.author || item.modified) && (
        <p className={`${styles.text} ${styles.hint}`}>{[item.author, item.modified].filter(Boolean).join(', ')}</p>
      )}
      {item.contents && (
        <p className={styles.text} data-selectable>
          {item.contents}
        </p>
      )}
      {replies.map((each) => (
        <div key={each.id} className={styles.reply}>
          {each.author && <p className={`${styles.text} ${styles.hint}`}>{each.author}</p>}
          <p className={styles.text} data-selectable>
            {each.contents}
          </p>
        </div>
      ))}
      {reply === null ? (
        changeable(item.id) && <Button variant="ghost" label="Reply" onClick={() => setReply('')} />
      ) : (
        <form
          className={styles.stack}
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <TextInput label="Reply" value={reply} onChange={type} />
          <div className={styles.row}>
            <Button variant="primary" type="submit" label="Send" />
            <Button label="Cancel" onClick={() => type(null)} />
          </div>
        </form>
      )}
    </li>
  )
}

export function CommentPanel({ session }: { session: Session }) {
  const { items, reading } = useAllComments(session.doc)
  const selected = useAnnot((s) => s.selected)
  const author = useAnnot((s) => s.author)
  // A reply to a reply hangs under the first comment.
  const parents = new Map(items.map((a) => [a.id, a.replyTo]))
  const rootOf = (id: string): string => {
    const seen = new Set<string>()
    while (parents.get(id) && !seen.has(id)) {
      seen.add(id)
      id = parents.get(id)!
    }
    return id
  }
  const top = items.filter((a) => !a.replyTo)
  const chosen = top.find((a) => selected?.sessionId === session.id && a.id === selected.id)

  return (
    <div className={styles.stack}>
      <Settings />
      {chosen && (chosen.subtype === 'Stamp' || chosen.subtype === 'FreeText') && (
        <CopyToPages key={chosen.id} session={session} item={chosen} />
      )}
      <TextInput
        label="Your name on comments"
        value={author}
        onChange={(author) => {
          useAnnot.setState({ author })
          remember('annotate.author', author)
        }}
      />
      <h2 className={styles.heading}>Comments ({top.length})</h2>
      {!top.length && <p className={styles.hint}>{reading ? 'Reading…' : 'No comments yet.'}</p>}
      <ul className={styles.list} aria-label="Comments">
        {top.map((item) => (
          <Comment
            key={item.id}
            session={session}
            item={item}
            replies={items.filter((a) => a.replyTo && rootOf(a.id) === item.id)}
          />
        ))}
      </ul>
    </div>
  )
}
