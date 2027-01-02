// The Ask panel: summaries and questions about the document in front.
import { Settings, Sparkles, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isLocal, type AiSettingsView } from '../../../../shared/features/ai'
import type { Session } from '../../doc/session'
import { parsePageRange } from '../../read/pageRange'
import { Button, Checkbox, IconButton, ProgressBar, RadioGroup, Tabs, TextInput, Toggle } from '../../ui'
import styles from './ai.module.css'
import { Answer } from './Answer'
import { ModelPicker } from './ModelPicker'
import type { Style } from './prompt'
import { ask, cancel, clearChat, destination, staysHere, summarize, type Scope } from './run'
import { PlanCard } from './PlanCard'
import { useSelection } from './selection'
import { changeSettings, chatOf, loadSettings, modelInfo, openSettings, report, useAi, useChat } from './store'
import { usePanelTab } from './tab'

function Working({ session }: { session: Session }) {
  const { busy, note } = useChat(session.id)
  if (!busy) return note ? <p className={styles.muted}>{note}</p> : null
  return (
    <div className={styles.working}>
      <ProgressBar label={note ?? 'Waiting for the answer'} />
      <Button label="Cancel" icon={<Square />} onClick={() => cancel(session.id)} />
    </div>
  )
}

// False only when the model is known not to take pictures.
function useSeesImages(): boolean {
  const settings = useAi((s) => s.settings)
  // Read again when the list arrives.
  useAi((s) => s.models)
  const info = settings && modelInfo(settings)
  return !info || !!info.vision
}

// True only when the model in use is known to call tools.
function useActs(): boolean {
  const settings = useAi((s) => s.settings)
  useAi((s) => s.models)
  return !!(settings && modelInfo(settings)?.agent)
}

function Summarize({ session, ready }: { session: Session; ready: boolean }) {
  const sees = useSeesImages()
  const { busy, summary } = useChat(session.id)
  const picked = useSelection((s) => s.picked)
  const selection = picked?.sessionId === session.id && picked.revision === session.revision ? picked : null
  const [scope, setScope] = useState('file')
  const [range, setRange] = useState('')
  const [style, setStyle] = useState<Style>('short')
  const [images, setImages] = useState(false)
  const pages = parsePageRange(range, session.doc.numPages)
  const chosen: Scope | null =
    scope === 'selection'
      ? selection && { kind: 'selection', page: selection.page, text: selection.text }
      : scope === 'pages'
        ? pages && { kind: 'pages', pages }
        : { kind: 'file' }
  return (
    <div className={styles.stack}>
      <RadioGroup
        label="What"
        value={scope}
        onChange={setScope}
        options={[
          { value: 'file', label: 'Whole file' },
          { value: 'pages', label: 'Page range' },
          { value: 'selection', label: 'Selected text' }
        ]}
      />
      {scope === 'pages' && (
        <TextInput
          label="Pages"
          value={range}
          onChange={setRange}
          error={pages ? undefined : `Pages from 1 to ${session.doc.numPages}, such as 1-3, 5`}
        />
      )}
      {scope === 'selection' && (
        <p className={styles.muted}>
          {selection
            ? `${selection.text.length} characters selected on page ${selection.page}.`
            : 'Select some text on a page.'}
        </p>
      )}
      <RadioGroup
        label="Length"
        value={style}
        onChange={(next) => setStyle(next as Style)}
        options={[
          { value: 'short', label: 'Short' },
          { value: 'detailed', label: 'Detailed' },
          { value: 'bullets', label: 'Bullet points' }
        ]}
      />
      <Checkbox
        label={scope === 'pages' ? 'Send page images (first 4)' : 'Send an image of the page'}
        checked={images && sees}
        disabled={!sees}
        onChange={setImages}
      />
      <Button
        label="Summarize"
        variant="primary"
        icon={<Sparkles />}
        disabled={!ready || !!busy || !chosen}
        onClick={() => chosen && void summarize(session, chosen, style, images && sees).catch(report)}
      />
      {busy !== 'ask' && <Working session={session} />}
      {summary && (
        <>
          {(summary.text || summary.error || summary.thinking) && <Answer turn={summary} session={session} />}
          {summary.text && !busy && (
            <Button label="Copy" onClick={() => void window.studio.copyText(summary.text).catch(report)} />
          )}
        </>
      )}
    </div>
  )
}

function Ask({ session, ready }: { session: Session; ready: boolean }) {
  const sees = useSeesImages()
  const { turns, busy } = useChat(session.id)
  const [question, setQuestion] = useState('')
  const [image, setImage] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const acts = useActs()
  const agent = useAi((s) => s.agent) && acts
  const last = turns.at(-1)?.text
  // Braces: scrollIntoView gives back a promise, which React would call as a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [turns.length, last])

  const go = (): void => {
    const asked = question.trim()
    if (!asked || !ready || busy) return
    setQuestion('')
    const before = turns.length
    void ask(session, asked, image && sees, agent)
      // Taken back, as when the notice is declined: the words return to the box.
      .then(() => chatOf(session.id).turns.length === before && setQuestion((now) => now || asked))
      .catch(report)
  }
  return (
    <div className={styles.stack}>
      {!turns.length && <p className={styles.muted}>Ask about this document. Answers point to its pages.</p>}
      {turns.map((turn, i) =>
        turn.role === 'user' ? (
          <p key={i} className={styles.question} data-selectable>
            {turn.text}
          </p>
        ) : (
          (turn.text || turn.error || turn.thinking) && (
            <div key={i} className={styles.stack}>
              <Answer turn={turn} session={session} />
              {turn.plan && <PlanCard session={session} at={i} plan={turn.plan} />}
            </div>
          )
        )
      )}
      <div ref={end} className={styles.end} />
      <div className={styles.composer}>
        {busy !== 'summary' && <Working session={session} />}
        {acts && (
          <Toggle label="Agent: let it change this PDF" checked={agent} disabled={!!busy} onChange={(on) => useAi.setState({ agent: on })} />
        )}
        <textarea
          className={styles.input}
          aria-label="Question"
          placeholder={agent ? 'Say what to change' : 'Ask a question'}
          rows={3}
          value={question}
          maxLength={4000}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            go()
          }}
        />
        <Checkbox
          label={`Send an image of page ${session.page}`}
          checked={image && sees}
          disabled={!sees}
          onChange={setImage}
        />
        <div className={styles.row}>
          <Button label={agent ? 'Plan changes' : 'Ask'} variant="primary" disabled={!ready || !!busy || !question.trim()} onClick={go} />
          {turns.length > 0 && !busy && (
            <IconButton label="Clear conversation" icon={<Trash2 />} onClick={() => clearChat(session.id)} />
          )}
        </div>
      </div>
    </div>
  )
}

function keyLine(settings: AiSettingsView): string | null {
  const { provider } = settings
  const { key, status, model } = settings.providers[provider]
  if (key === 'none' && provider !== 'custom' && !isLocal(provider)) return 'Add a key to use this provider.'
  if (!model) return 'Choose a model.'
  return status && status !== 'Active' ? `Key: ${status}` : null
}

export function AskPanel({ session }: { session: Session }) {
  const settings = useAi((s) => s.settings)
  // Where the text goes is known once the list is in.
  useAi((s) => s.models)
  const tab = usePanelTab((s) => s.tab)
  const busy = useChat(session.id).busy
  useEffect(() => void loadSettings().catch(report), [])
  if (!settings) return <ProgressBar label="Loading" />

  const { provider } = settings
  const { key, model } = settings.providers[provider]
  const ready = !!model && (provider === 'custom' ? !!settings.customUrl : isLocal(provider) || key !== 'none')
  const line = keyLine(settings)
  return (
    <div className={styles.panel}>
      <ModelPicker settings={settings} disabled={!!busy} />
      <div className={styles.row}>
        <p className={styles.muted}>
          {staysHere(settings) ? 'Text stays on this PC.' : `Text is sent to ${destination(settings)}.`}
        </p>
        <IconButton label="AI settings" icon={<Settings />} onClick={openSettings} />
      </div>
      {line && <p className={styles.warning}>{line}</p>}
      {!staysHere(settings) && (
        <Toggle
          label="Hide sensitive items"
          checked={settings.mask}
          disabled={!!busy}
          onChange={(mask) => void changeSettings({ mask }).catch(report)}
        />
      )}
      <Tabs
        label="Summarize or ask"
        value={tab}
        onChange={(next) => usePanelTab.setState({ tab: next as 'summarize' | 'ask' })}
        tabs={[
          { value: 'summarize', label: 'Summarize', content: <Summarize session={session} ready={ready} /> },
          { value: 'ask', label: 'Ask', content: <Ask session={session} ready={ready} /> }
        ]}
      />
    </div>
  )
}
