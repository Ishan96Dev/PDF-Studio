// The Measure task: its toolbar, the scale, and the measurements made.
import { MousePointer2, Pentagon, Ruler, Scaling, Spline, Trash2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { Session } from '../../doc/session'
import { Button, IconButton, NumberInput, Select, toast } from '../../ui'
import { scrollToPage } from '../../view/state'
import { Toolbar, ToolGroup } from '../Toolbar'
import styles from './annotate.module.css'
import { calibrate, formatMeasure } from './geometry'
import { useAllComments, type Found } from './list'
import { changeable, remove } from './Selection'
import { useAnnot, type MeasureTool } from './state'

const TOOLS: [MeasureTool, string, LucideIcon][] = [
  ['select', 'Select measurements', MousePointer2],
  ['distance', 'Distance', Ruler],
  ['perimeter', 'Perimeter', Spline],
  ['area', 'Area', Pentagon],
  ['calibrate', 'Set the scale', Scaling]
]

export function MeasureToolbar() {
  const tool = useAnnot((s) => s.measureTool)
  return (
    <Toolbar label="Measure">
      <ToolGroup label="Measure">
        {TOOLS.map(([id, label, Icon]) => (
          <IconButton
            key={id}
            label={label}
            icon={<Icon />}
            pressed={tool === id}
            onClick={() => useAnnot.setState({ measureTool: id, selected: null, calibrating: null })}
          />
        ))}
      </ToolGroup>
    </Toolbar>
  )
}

const HINTS: Record<MeasureTool, string> = {
  select: 'Click a measurement to move or delete it.',
  distance: 'Click the two ends.',
  perimeter: 'Click each corner. Double click or press Enter to finish.',
  area: 'Click each corner. Double click or press Enter to finish.',
  calibrate: 'Click the two ends of a length you know.'
}

const UNITS = ['mm', 'cm', 'm', 'km', 'in', 'ft', 'yd', 'mi']

// A measurement is one of ours by what it says: a number and a unit.
const isMeasure = (a: Found): boolean =>
  ['Line', 'PolyLine', 'Polygon'].includes(a.subtype) && new RegExp(`^[\\d.]+ (${UNITS.join('|')})²?$`).test(a.contents)

function Calibrate({ session, points }: { session: Session; points: number }) {
  const [length, setLength] = useState(1)
  const [unit, setUnit] = useState('m')
  const set = (): void => {
    const scale = calibrate(points, length, unit)
    if (!scale) return toast('Enter a length greater than zero.', 'error')
    useAnnot.setState(({ scales }) => ({
      scales: { ...scales, [session.id]: scale },
      calibrating: null,
      measureTool: 'distance'
    }))
  }
  return (
    <div className={styles.stack}>
      <NumberInput label="The line is really" min={0} max={1000000} value={length} onChange={setLength} />
      <Select label="Unit" value={unit} onChange={setUnit} options={UNITS.map((u) => ({ value: u, label: u }))} />
      <Button variant="primary" label="Set scale" onClick={set} />
    </div>
  )
}

export function MeasurePanel({ session }: { session: Session }) {
  const tool = useAnnot((s) => s.measureTool)
  const calibrating = useAnnot((s) => s.calibrating)
  const scale = useAnnot((s) => s.scales[session.id]) ?? null
  const penColor = useAnnot((s) => s.penColor)
  const { items, reading } = useAllComments(session.doc)
  const measures = items.filter(isMeasure)

  return (
    <div className={styles.stack}>
      <p className={styles.hint}>{HINTS[tool]}</p>
      {calibrating !== null && <Calibrate session={session} points={calibrating} />}
      <p className={styles.hint}>
        {scale
          ? `Scale: 100 mm on the page is ${formatMeasure('distance', (100 * 72) / 25.4, scale)}.`
          : 'Scale: sizes on paper. Use Set the scale for drawings and maps.'}
      </p>
      {scale && (
        <Button
          label="Back to paper size"
          onClick={() =>
            useAnnot.setState(({ scales }) => {
              const rest = { ...scales }
              delete rest[session.id]
              return { scales: rest }
            })
          }
        />
      )}
      <Select
        label="Line colour"
        value={penColor}
        onChange={(penColor) => useAnnot.setState({ penColor })}
        options={[
          { value: '#C2412D', label: 'Coral' },
          { value: '#1D4ED8', label: 'Blue' },
          { value: '#1B7A46', label: 'Green' },
          { value: '#111111', label: 'Black' }
        ]}
      />
      <h2 className={styles.heading}>Measurements ({measures.length})</h2>
      {!measures.length && <p className={styles.hint}>{reading ? 'Reading…' : 'Measurements are saved on the page.'}</p>}
      <ul className={styles.list} aria-label="Measurements">
        {measures.map((item) => (
          <li key={item.id} className={styles.card}>
            <div className={styles.cardHead}>
              <button type="button" className={styles.goto} onClick={() => scrollToPage(session.id, item.page)}>
                <span data-selectable>{item.contents}</span>, page {item.page}
              </button>
              {changeable(item.id) && (
                <IconButton label={`Delete ${item.contents}`} icon={<Trash2 />} onClick={() => void remove(session, item)} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
