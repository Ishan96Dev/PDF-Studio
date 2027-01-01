export type Unit = 'in' | 'mm'
export type Ticks = { major: { at: number; label: string }[]; minor: number[] }

// In the unit itself; the first that leaves enough room is used.
const STEPS: Record<Unit, { major: number[]; minor: number[] }> = {
  in: { major: [1, 2, 5, 10, 20, 50], minor: [1 / 8, 1 / 4, 1 / 2, 1, 5, 10] },
  mm: { major: [10, 20, 50, 100, 200, 500], minor: [1, 2, 5, 10, 50, 100] }
}
const LABEL_ROOM = 40
const TICK_ROOM = 4

// `origin` is where zero falls along a ruler `length` pixels long.
export function rulerTicks(origin: number, length: number, pxPerUnit: number, unit: Unit): Ticks {
  const ticks: Ticks = { major: [], minor: [] }
  if (!(pxPerUnit > 0)) return ticks
  const pick = (steps: number[], room: number): number =>
    steps.find((step) => step * pxPerUnit >= room) ?? steps[steps.length - 1]
  const major = pick(STEPS[unit].major, LABEL_ROOM)
  const minor = pick(STEPS[unit].minor, TICK_ROOM)
  const every = Math.round(major / minor)
  const space = minor * pxPerUnit
  for (let i = Math.ceil(-origin / space); origin + i * space <= length; i++) {
    const at = origin + i * space
    if (i % every === 0) ticks.major.push({ at, label: String(Math.abs((i / every) * major)) })
    else ticks.minor.push(at)
  }
  return ticks
}
