// One action on many files, with a result for each.
import { FilePlus2, FolderOpen, Play, Square, X } from 'lucide-react'
import type { DragEvent } from 'react'
import { create } from 'zustand'
import type { OpenedFile } from '../../../../../shared/api'
import { runOp, runTask } from '../../../edit/client'
import { Button, IconButton, ProgressBar, RadioGroup, Select, TextInput, toast } from '../../../ui'
import { stem } from '../actions'
import { runBatch, type ItemResult, type Output } from '../batch'
import type { Compressed, Level } from '../core/compress'
import type { Inspection } from '../core/merge'
import * as render from '../render'
import {
  NUMBERS,
  numbersOp,
  NumbersFields,
  WATERMARK,
  watermarkOp,
  WatermarkFields,
  type NumbersChoice,
  type WatermarkChoice
} from './Fields'
import styles from './organize.module.css'

const ACTIONS = [
  { value: 'compress', label: 'Compress' },
  { value: 'word', label: 'Convert to Word' },
  { value: 'text', label: 'Convert to text' },
  { value: 'images', label: 'Convert to pictures' },
  { value: 'watermark', label: 'Add a watermark' },
  { value: 'numbers', label: 'Add page numbers' },
  { value: 'password', label: 'Set a password' }
]

type State = {
  files: OpenedFile[]
  results: ItemResult[]
  action: string
  level: string
  password: string
  mark: WatermarkChoice
  numbers: NumbersChoice
  running: boolean
  stop: AbortController | null
}

const useBatch = create<State>(() => ({
  files: [],
  results: [],
  action: 'compress',
  level: 'balanced',
  password: '',
  mark: WATERMARK,
  numbers: NUMBERS,
  running: false,
  stop: null
}))

const set = useBatch.setState

export function BatchView() {
  const { files, results, action, level, password, mark, numbers, running, stop } = useBatch()

  const add = (more: Promise<OpenedFile[]>): void =>
    void more
      .then((list) => set((now) => ({ files: [...now.files, ...list], results: [] })))
      .catch((error) => toast(error.message, 'error'))

  async function work(file: OpenedFile, signal?: AbortSignal): Promise<Output[]> {
    const bytes = file.data
    const name = stem(file.name)
    const found = await runTask<Inspection>('organize.inspect', { bytes }, { signal })
    if ('error' in found) throw new Error(found.error)
    const pages = Array.from({ length: found.pages }, (_, i) => i + 1)
    const changed = async (op: { type: string }, ending: string): Promise<Output[]> => [
      { name: `${name}-${ending}.pdf`, data: (await runOp(bytes, op, undefined, { signal })).bytes }
    ]
    if (action === 'compress') {
      const result = await runTask<Compressed>('organize.compress', { bytes, level: level as Level }, { signal })
      if (result.after >= result.before) throw new Error('It is already as small as this level can make it.')
      return [{ name: `${name}-compressed.pdf`, data: result.bytes }]
    }
    if (action === 'watermark') return changed(watermarkOp(mark, pages), 'watermarked')
    if (action === 'numbers') return changed(numbersOp(numbers, pages), 'numbered')
    if (action === 'password') return changed({ type: 'organize.setPassword', newPassword: password } as { type: string }, 'protected')
    return render.withDoc(bytes, undefined, async (doc) => {
      if (action === 'images') return render.toImages(doc, pages, { format: 'png', dpi: 150 }, name, { signal })
      if (action === 'word') return [{ name: `${name}.docx`, data: await render.toWord(doc, pages, { signal }) }]
      const text = await render.toText(doc, pages, { signal })
      return [{ name: `${name}.txt`, data: new TextEncoder().encode(text) }]
    })
  }

  async function start(): Promise<void> {
    const folder = await window.studio.chooseFolder()
    if (!folder) return
    const stop = new AbortController()
    set({ stop, running: true, results: [] })
    try {
      await runBatch(
        files,
        work,
        (name, data) => window.studio.writeToFolder(folder, name, data),
        (i, result) =>
          set((now) => {
            const next = [...now.results]
            next[i] = result
            return { results: next }
          }),
        stop.signal
      )
    } finally {
      set({ running: false })
    }
  }

  function onDrop(event: DragEvent): void {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    // The window would open them as documents.
    event.stopPropagation()
    if (!running) add(window.studio.pickDropped([...event.dataTransfer.files], 'pdf'))
  }

  const finished = results.filter((r) => r && r.status !== 'waiting' && r.status !== 'working').length
  const ready =
    files.length > 0 &&
    (action !== 'password' || password !== '') &&
    (action !== 'watermark' || !!mark.picture || mark.text.trim() !== '')

  return (
    <div className={styles.page} data-drop-card="batch" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <div className={styles.column}>
        <h2 className={styles.heading}>Batch</h2>
        <p className={styles.muted}>Results go into a folder you choose. Your original files are not changed.</p>
        <div className={styles.row}>
          <Button label="Add PDFs" icon={<FilePlus2 />} disabled={running} onClick={() => add(window.studio.pickFiles('pdf', true))} />
          {files.length > 0 && (
            <Button
              variant="ghost"
              label="Clear list"
              disabled={running}
              onClick={() => set({ files: [], results: [] })}
            />
          )}
        </div>
        {files.length === 0 ? (
          <p className={styles.muted}>Add PDF files, or drop them here.</p>
        ) : (
          <ul className={styles.list} aria-label="Files">
            {files.map((file, i) => {
              const result = results[i]
              return (
                <li key={`${i}-${file.path}`} className={styles.item}>
                  <span className={styles.name} title={file.path}>
                    {file.name}
                  </span>
                  <span
                    className={result?.status === 'failed' ? styles.error : result?.status === 'done' ? styles.done : styles.note}
                    role="status"
                    data-selectable
                  >
                    {{ waiting: 'Waiting', working: 'Working…', done: 'Done', failed: result?.message, skipped: 'Skipped' }[
                      result?.status ?? 'waiting'
                    ]}
                  </span>
                  {result?.outputs?.[0] && (
                    <IconButton
                      label={`Show the result for ${file.name} in its folder`}
                      icon={<FolderOpen />}
                      onClick={() => void window.studio.showInFolder(result.outputs![0]).catch((e) => toast(e.message, 'error'))}
                    />
                  )}
                  <IconButton
                    label={`Remove ${file.name}`}
                    icon={<X />}
                    disabled={running}
                    onClick={() => set({ files: files.filter((_, at) => at !== i), results: [] })}
                  />
                </li>
              )
            })}
          </ul>
        )}
        <Select label="What to do" value={action} onChange={(action) => set({ action })} options={ACTIONS} disabled={running} />
        {action === 'compress' && (
          <RadioGroup
            label="Level"
            value={level}
            onChange={(level) => set({ level })}
            disabled={running}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'balanced', label: 'Balanced' },
              { value: 'strong', label: 'Strong' }
            ]}
          />
        )}
        {action === 'watermark' && (
          <div className={styles.form}>
            <WatermarkFields value={mark} onChange={(mark) => set({ mark })} />
          </div>
        )}
        {action === 'numbers' && (
          <div className={styles.form}>
            <NumbersFields value={numbers} onChange={(numbers) => set({ numbers })} />
          </div>
        )}
        {action === 'password' && (
          <TextInput label="Password for the new files" type="password" value={password} onChange={(password) => set({ password })} disabled={running} />
        )}
        {running && <ProgressBar label={`${finished} of ${files.length} files`} value={(100 * finished) / files.length} />}
        <div className={styles.row}>
          {running ? (
            <Button label="Cancel" icon={<Square />} onClick={() => stop?.abort()} />
          ) : (
            <Button
              variant="primary"
              label="Choose folder and run"
              icon={<Play />}
              disabled={!ready}
              onClick={() => void start().catch((e) => toast(e.message, 'error'))}
            />
          )}
        </div>
      </div>
    </div>
  )
}
