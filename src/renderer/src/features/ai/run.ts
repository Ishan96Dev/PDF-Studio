// From the pages to an answer: read, hide, ask before the first send, stream.
import { PROVIDER_NAMES, type AiImage, type AiMessage, type AiSettingsView } from '../../../../shared/features/ai'
import { confirm } from '../../app/confirm'
import type { Session } from '../../doc/session'
import { readPages } from '../../read/text'
import { detectSensitive } from '../protect/detect'
import { createMasker, type Masker } from './mask'
import { pageImages } from './images'
import {
  askMessages,
  combineMessage,
  partMessage,
  pickPages,
  ROOM,
  splitParts,
  stripThinking,
  summarizeMessage,
  SYSTEM,
  type Page,
  type Style
} from './prompt'
import { changeSettings, chatOf, loadSettings, patchChat, useAi, type Turn } from './store'

export type Scope = { kind: 'file' } | { kind: 'pages'; pages: number[] } | { kind: 'selection'; page: number; text: string }

const NO_TEXT = 'These pages have no text to send. Run Scan (OCR) first, or send page images.'

// As shown to the user: where the text is going.
export function destination(settings: AiSettingsView): string {
  if (settings.provider !== 'custom') return PROVIDER_NAMES[settings.provider]
  return settings.customUrl ? new URL(settings.customUrl).host : 'your own address'
}

const NVIDIA_TERMS =
  "NVIDIA's API Trial Terms allow free use for testing and evaluation only, not production. " +
  'Do not upload personal or confidential data: NVIDIA may log what you send and use it to improve its products. ' +
  'Real documents need a paid NVIDIA subscription or a different provider.'

async function accepted(settings: AiSettingsView): Promise<boolean> {
  const { provider } = settings
  if (settings.accepted.includes(provider)) return true
  const to = destination(settings)
  const terms =
    provider === 'nvidia' ? NVIDIA_TERMS : "That provider's own terms and charges apply to what you send."
  const answer = await confirm({
    title: `Send document text to ${to}?`,
    message: `Summarize and Ask send text from your document over the network to ${to}. ${terms} Hiding sensitive items can miss things.`,
    actions: [
      { id: 'no', label: 'Cancel' },
      { id: 'yes', label: 'Accept and send', primary: true }
    ]
  })
  if (answer !== 'yes') return false
  await changeSettings({ accept: provider })
  return true
}

// Asked every time: pictures are not masked.
async function imagesAllowed(settings: AiSettingsView, pages: number[]): Promise<boolean> {
  const answer = await confirm({
    title: 'Send page images?',
    message: `Page images are not masked. Everything visible on page ${pages.join(', ')} will be sent to ${destination(settings)}.`,
    actions: [
      { id: 'no', label: 'Cancel' },
      { id: 'yes', label: 'Send images', primary: true }
    ]
  })
  return answer === 'yes'
}

let lastRequest = 0

// One streamed request. Throws what the provider's answer means.
async function send(
  settings: AiSettingsView,
  messages: AiMessage[],
  signal: AbortSignal,
  onText: (text: string) => void,
  images?: AiImage[]
): Promise<string> {
  signal.throwIfAborted()
  const id = `ai-${Date.now()}-${++lastRequest}`
  let text = ''
  const stopListening = window.studio.on('ai', 'chunk', (payload) => {
    const chunk = payload as { id: string; text: string }
    if (chunk.id !== id) return
    text += chunk.text
    onText(text)
  })
  const cancel = (): void => void window.studio.ai.cancel({ id }).catch(console.error)
  signal.addEventListener('abort', cancel)
  try {
    const result = await window.studio.ai.chat({
      id,
      provider: settings.provider,
      system: SYSTEM,
      messages,
      images
    })
    if (result.text) onText(result.text)
    if (result.cancelled) signal.throwIfAborted()
    if (result.error) {
      // The key's status may have changed.
      void loadSettings().catch(console.error)
      throw new Error(result.error)
    }
    return result.text
  } finally {
    signal.removeEventListener('abort', cancel)
    stopListening()
  }
}

async function textOf(session: Session, scope: Scope, signal: AbortSignal): Promise<Page[]> {
  if (scope.kind === 'selection') return [{ page: scope.page, text: scope.text }]
  const all = (await readPages(session.doc, signal)).map(({ text }, i) => ({ page: i + 1, text }))
  const chosen = scope.kind === 'file' ? all : all.filter((p) => scope.pages.includes(p.page))
  return chosen.filter((p) => p.text.trim())
}

// Hides what is sensitive, having looked through all of it first.
function hidden(masker: Masker | undefined, pages: Page[], history: AiMessage[], question: string) {
  if (!masker) return { pages, history, question }
  const all = [...pages.map((p) => p.text), ...history.map((m) => m.text), question]
  all.forEach((text) => masker.mask(text))
  return {
    pages: pages.map(({ page, text }) => ({ page, text: masker.mask(text) })),
    history: history.map(({ role, text }) => ({ role, text: masker.mask(text) })),
    question: masker.mask(question)
  }
}

type Started = { settings: AiSettingsView; signal: AbortSignal; masker?: Masker }

// The parts common to both: one request at a time for a document, the notice,
// and what Cancel stops.
async function run(
  session: Session,
  kind: 'ask' | 'summary',
  images: number[],
  work: (started: Started) => Promise<void>,
  failed: (message: string | undefined) => void
): Promise<void> {
  const { id } = session
  if (chatOf(id).busy) return
  const settings = useAi.getState().settings
  if (!settings) return
  const stop = new AbortController()
  patchChat(id, { busy: kind, stop, note: undefined })
  try {
    if (!(await accepted(settings))) return failed(undefined)
    if (images.length && !(await imagesAllowed(settings, images))) return failed(undefined)
    let masker = chatOf(id).masker
    if (settings.mask && !masker) patchChat(id, { masker: (masker = createMasker(detectSensitive)) })
    await work({ settings, signal: stop.signal, masker: settings.mask ? masker : undefined })
  } catch (error) {
    if (stop.signal.aborted) return failed(undefined)
    failed(error instanceof Error ? error.message.replace(/^Error: /, '') : 'That did not work.')
    console.error(error)
  } finally {
    // Gone if the document was closed.
    if (useAi.getState().chats[id]) patchChat(id, { busy: undefined, stop: undefined })
  }
}

const shown = (masker: Masker | undefined, text: string): string => {
  const answer = stripThinking(text)
  return masker ? masker.restore(answer) : answer
}

export function summarize(session: Session, scope: Scope, style: Style, withImages: boolean): Promise<void> {
  const { id } = session
  const imagePages = !withImages
    ? []
    : scope.kind === 'pages'
      ? scope.pages.slice(0, 4)
      : [scope.kind === 'selection' ? scope.page : session.page]
  const set = (summary: Turn | undefined): void => {
    if (useAi.getState().chats[id]) patchChat(id, { summary })
  }
  let text = ''
  // Until it starts, the last summary stays as it is.
  let started = false
  return run(
    session,
    'summary',
    imagePages,
    async ({ settings, signal, masker }) => {
      started = true
      set({ role: 'assistant', text: '' })
      patchChat(id, { note: 'Reading the pages' })
      const read = hidden(masker, await textOf(session, scope, signal), [], '').pages
      if (!read.length && !imagePages.length) throw new Error(NO_TEXT)
      const images = await pageImages(session.doc, imagePages, signal)
      const onText = (answer: string): void => set({ role: 'assistant', text: (text = shown(masker, answer)) })

      let parts = splitParts(read)
      let last = summarizeMessage(parts[0] ?? [], style)
      if (parts.length > 1) {
        // Too long for one request: notes on each part, then one summary of them.
        let notes: string[] = []
        for (const [i, part] of parts.entries()) {
          patchChat(id, { note: `Reading part ${i + 1} of ${parts.length}` })
          notes.push(stripThinking(await send(settings, [{ role: 'user', text: partMessage(part) }], signal, () => {})))
        }
        // Each note is short, so this halves them at least until they fit.
        while (notes.join('\n\n').length > ROOM && notes.length > 1) {
          patchChat(id, { note: 'Condensing the notes' })
          parts = splitParts(notes.map((note, i) => ({ page: i + 1, text: note })))
          const shorter: string[] = []
          for (const part of parts) {
            const joined = part.map((p) => p.text).join('\n\n')
            const message = `${combineMessage([joined], 'bullets')} Keep it short and keep the page numbers.`
            shorter.push(stripThinking(await send(settings, [{ role: 'user', text: message }], signal, () => {})))
          }
          if (shorter.length >= notes.length) break
          notes = shorter
        }
        last = combineMessage([notes.join('\n\n').slice(0, ROOM)], style)
      }
      patchChat(id, { note: 'Writing the summary' })
      await send(settings, [{ role: 'user', text: last }], signal, onText, images)
      patchChat(id, { note: undefined })
    },
    (error) => {
      if (!useAi.getState().chats[id]) return
      patchChat(id, { note: undefined })
      if (error) set({ role: 'assistant', text, error })
      else if (started && !text) set(undefined)
    }
  )
}

// Only exchanges that got an answer go back to the model.
function historyOf(turns: Turn[]): AiMessage[] {
  const history: AiMessage[] = []
  for (let i = 0; i + 1 < turns.length; i += 2) {
    if (turns[i + 1].text) history.push(turns[i], turns[i + 1])
  }
  return history.slice(-20).map(({ role, text }) => ({ role, text }))
}

export function ask(session: Session, question: string, withImage: boolean): Promise<void> {
  const { id, page } = session
  const before = chatOf(id).turns
  const imagePages = withImage ? [page] : []
  let text = ''
  const set = (answer: Turn): void => {
    if (useAi.getState().chats[id]) patchChat(id, { turns: [...before, { role: 'user', text: question }, answer] })
  }
  return run(
    session,
    'ask',
    imagePages,
    async ({ settings, signal, masker }) => {
      set({ role: 'assistant', text: '' })
      patchChat(id, { note: 'Reading the pages' })
      const read = await textOf(session, { kind: 'file' }, signal)
      if (!read.length && !imagePages.length) throw new Error(NO_TEXT)
      const safe = hidden(masker, read, historyOf(before), question)
      const picked = pickPages(safe.pages, safe.question)
      const note =
        picked.length < safe.pages.length || picked.some((p, i) => p.text !== safe.pages[i]?.text)
          ? `The file is long. Sent pages ${picked.map((p) => p.page).join(', ')}.`
          : undefined
      patchChat(id, { note })
      const images = await pageImages(session.doc, imagePages, signal)
      await send(
        settings,
        askMessages(picked, safe.history, safe.question),
        signal,
        (answer) => set({ role: 'assistant', text: (text = shown(masker, answer)) }),
        images
      )
    },
    (error) => {
      if (!useAi.getState().chats[id]) return
      patchChat(id, { note: undefined })
      if (error) set({ role: 'assistant', text, error })
      // Cancelled before any of the answer came: the question is taken back.
      else if (!text) patchChat(id, { turns: before })
    }
  )
}

export const cancel = (id: string): void => chatOf(id).stop?.abort()

export const clearChat = (id: string): void => patchChat(id, { turns: [], masker: undefined, note: undefined })
