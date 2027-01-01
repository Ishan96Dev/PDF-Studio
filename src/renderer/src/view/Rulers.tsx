import { useMemo } from 'react'
import styles from './Rulers.module.css'
import { rulerTicks, type Unit } from './ruler'
import { useView } from './state'

// CSS pixels per unit at 100%.
const PIXELS: Record<Unit, number> = { in: 96, mm: 96 / 25.4 }
const NAMES: Record<Unit, string> = { in: 'inches', mm: 'millimetres' }

// Measured from the edge of the current page, which `origin` places.
export function Ruler({
  side,
  origin,
  length,
  zoom
}: {
  side: 'top' | 'left'
  origin: number
  length: number
  zoom: number
}) {
  const unit = useView((s) => s.unit)
  const { major, minor } = useMemo(
    () => rulerTicks(origin, length, PIXELS[unit] * zoom, unit),
    [origin, length, zoom, unit]
  )
  const top = side === 'top'
  // A line from the edge next to the page, `size` percent of the ruler deep.
  const tick = (at: number, size: number, key: string) => {
    const from = `${100 - size}%`
    return top ? (
      <line key={key} x1={at} x2={at} y1={from} y2="100%" />
    ) : (
      <line key={key} x1={from} x2="100%" y1={at} y2={at} />
    )
  }
  return (
    <svg className={`${styles.ruler} ${top ? styles.top : styles.left}`} data-ruler={side} aria-hidden="true">
      {minor.map((at, i) => tick(at, 25, `m${i}`))}
      {major.map(({ at, label }, i) => (
        <g key={i}>
          {tick(at, 100, 'line')}
          {top ? (
            <text x={at} y="0" dx="3" dy="1em">
              {label}
            </text>
          ) : (
            // Turned to read upwards, starting just above its line.
            <svg y={at} overflow="visible">
              <text transform="rotate(-90)" x="3" y="0" dy="1em">
                {label}
              </text>
            </svg>
          )}
        </g>
      ))}
    </svg>
  )
}

export function UnitToggle() {
  const unit = useView((s) => s.unit)
  const other: Unit = unit === 'in' ? 'mm' : 'in'
  const label = `Ruler units: ${NAMES[unit]}. Switch to ${NAMES[other]}`
  return (
    <button
      type="button"
      className={styles.unit}
      aria-label={label}
      title={label}
      onClick={() => useView.setState({ unit: other })}
    >
      {unit}
    </button>
  )
}
