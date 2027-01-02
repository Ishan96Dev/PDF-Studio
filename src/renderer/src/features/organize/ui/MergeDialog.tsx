// Choosing and ordering the files to be joined into one.
import { FilePlus2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { OpenedFile } from '../../../../../shared/api'
import { useSessions } from '../../../doc/session'
import { runTask } from '../../../edit/client'
import { Button, TextInput, toast } from '../../../ui'
import { close, mergeFiles } from '../actions'
import type { Inspection } from '../core/merge'
import { Frame } from './Dialogs'
import { FileList } from './FileList'
import styles from './organize.module.css'

type Row = { name: string; bytes: Uint8Array; password?: string; pages?: number; error?: string; locked?: boolean }

const check = (row: Row): Promise<Inspection> =>
  runTask<Inspection>('organize.inspect', { bytes: row.bytes, password: row.password })

export function MergeDialog({ sessionId, files }: { sessionId?: string; files?: OpenedFile[] }) {
  const [rows, setRows] = useState<Row[]>([])
  const started = useRef(false)

  const change = (bytes: Uint8Array, changes: Partial<Row>): void =>
    setRows((now) => now.map((row) => (row.bytes === bytes ? { ...row, ...changes } : row)))

  const look = (row: Row): void =>
    void check(row)
      .then((found) =>
        change(
          row.bytes,
          'pages' in found ? { pages: found.pages, error: undefined } : { error: found.error, locked: found.locked }
        )
      )
      .catch((error) => change(row.bytes, { error: error.message }))

  const add = (more: Row[]): void => {
    setRows((now) => [...now, ...more])
    more.forEach(look)
  }

  // The open document's bytes, to know its row again.
  const front = useRef<Uint8Array | null>(null)
  const fromFiles = (list: OpenedFile[]): Row[] => list.map((f) => ({ name: f.name, bytes: f.data }))

  // The document in front comes first, then the files that were chosen.
  useEffect(() => {
    if (started.current) return
    started.current = true
    const open = useSessions.getState().sessions.find((s) => s.id === sessionId)
    front.current = open?.bytes ?? null
    add([
      ...(open ? [{ name: open.name, bytes: open.bytes, password: open.password }] : []),
      ...fromFiles(files ?? [])
    ])
  }, [])

  const usable = rows.filter((row) => row.pages !== undefined)
  const total = usable.reduce((sum, row) => sum + row.pages!, 0)

  return (
    <Frame
      title="Merge PDFs"
      action="Merge"
      disabled={rows.length < 2 || !usable.length}
      onAction={() => {
        close()
        void mergeFiles(
          rows.map(({ name, bytes, password }) => ({ name, bytes, password })),
          sessionId ? { sessionId, index: rows.findIndex((row) => row.bytes === front.current) } : undefined
        )
      }}
    >
      <p className={styles.muted}>Drag the files into order, or use Alt with the arrow keys.</p>
      <FileList
        names={rows.map((row) => row.name)}
        onMove={(from, to) =>
          setRows((now) => {
            const next = [...now]
            next.splice(to, 0, ...next.splice(from, 1))
            return next
          })
        }
        onRemove={(i) => setRows((now) => now.filter((_, at) => at !== i))}
        extra={(i) => {
          const row = rows[i]
          if (row.pages !== undefined) return <span className={styles.note}>{row.pages} pages</span>
          return <span className={styles.error}>{row.error ?? 'Reading…'}</span>
        }}
      />
      {rows.map(
        (row, i) =>
          row.locked &&
          row.pages === undefined && (
            <div key={i} className={styles.row}>
              <TextInput
                label={`Password for ${row.name}`}
                type="password"
                value={row.password ?? ''}
                onChange={(password) => change(row.bytes, { password })}
              />
              <Button label="Unlock" onClick={() => look(row)} />
            </div>
          )
      )}
      <div className={`${styles.row} ${styles.middle}`}>
        <Button
          label="Add files"
          icon={<FilePlus2 />}
          onClick={() =>
            void window.studio
              .pickFiles('pdf', true)
              .then((more) => add(fromFiles(more)))
              .catch((e) => toast(e.message, 'error'))
          }
        />
        <span className={styles.note} role="status">
          {total} pages in all
        </span>
      </div>
    </Frame>
  )
}
