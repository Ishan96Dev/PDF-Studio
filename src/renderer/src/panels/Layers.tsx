import type { CSSProperties } from 'react'
import type { Session } from '../doc/session'
import { Checkbox } from '../ui'
import { layerConfig } from '../view/layers'
import { useView } from '../view/state'
import { Note, readable, useFromDocument } from './common'
import styles from './SidePanel.module.css'

const MOST = 500

type Config = Awaited<ReturnType<typeof layerConfig>>
type Row = { level: number; id?: string; name: string }
type Entry = string | { name: string | null; order: Entry[] }

// The layers as the file arranges them, groups and all.
function rowsOf(config: Config): Row[] {
  const rows: Row[] = []
  const waiting: [Entry, number][] = []
  const wait = (entries: Entry[], level: number): void => {
    for (let i = Math.min(entries.length, MOST) - 1; i >= 0; i--) waiting.push([entries[i], level])
  }
  wait(config.getOrder() ?? [], 0)
  while (waiting.length && rows.length < MOST) {
    const [entry, level] = waiting.pop()!
    if (typeof entry === 'string') {
      const group = config.getGroup(entry)
      if (group) rows.push({ level, id: entry, name: readable(String(group.name ?? '')) })
    } else {
      if (entry.name) rows.push({ level, name: readable(entry.name) })
      wait(entry.order, entry.name ? level + 1 : level)
    }
  }
  return rows
}

export function Layers({ session }: { session: Session }) {
  const { id, doc } = session
  const { data: config, failed } = useFromDocument(() => layerConfig(doc))
  // Showing one layer may hide another, so every box is read again.
  useView((s) => s.layers[id])

  if (failed) return <Note>The layers couldn&apos;t be read.</Note>
  if (!config) return <Note>Reading layers…</Note>
  const rows = rowsOf(config)
  if (!rows.length) return <Note>This file has no layers.</Note>

  const show = (layer: string, visible: boolean): void => {
    config.setVisibility(layer, visible)
    useView.setState(({ layers }) => ({ layers: { ...layers, [id]: (layers[id] ?? 0) + 1 } }))
  }

  return (
    <ul className={styles.list} aria-label="Layers">
      {rows.map(({ level, id: layer, name }, i) => (
        <li
          key={layer ?? i}
          className={layer ? styles.layer : styles.group}
          style={{ '--level': level } as CSSProperties}
        >
          {layer ? (
            <Checkbox label={name} checked={config.getGroup(layer).visible} onChange={(v) => show(layer, v)} />
          ) : (
            name
          )}
        </li>
      ))}
    </ul>
  )
}
