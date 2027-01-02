// Which pages are chosen, and the order that moving them gives. Pages from 1.
export type Selection = { pages: ReadonlySet<number>; anchor: number | null }

export const NOTHING: Selection = { pages: new Set(), anchor: null }

export function clickSelect(selection: Selection, page: number, keys: { ctrl?: boolean; shift?: boolean }): Selection {
  const { anchor } = selection
  if (keys.shift && anchor !== null) {
    const pages = new Set(keys.ctrl ? selection.pages : [])
    for (let p = Math.min(anchor, page); p <= Math.max(anchor, page); p++) pages.add(p)
    return { pages, anchor }
  }
  if (!keys.ctrl) return { pages: new Set([page]), anchor: page }
  const pages = new Set(selection.pages)
  if (!pages.delete(page)) pages.add(page)
  return { pages, anchor: page }
}

const all = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1)

// The chosen pages, together, in front of page `before` (count + 1 for the end).
export function movePages(count: number, chosen: number[], before: number): number[] {
  const moving = new Set(chosen)
  const rest = all(count).filter((p) => !moving.has(p))
  const at = rest.filter((p) => p < before).length
  rest.splice(at, 0, ...all(count).filter((p) => moving.has(p)))
  return rest
}

// Each chosen page one place earlier or later, as far as there is room.
export function shiftPages(count: number, chosen: number[], by: -1 | 1): number[] {
  const order = all(count)
  const moving = new Set(chosen)
  const at = by < 0 ? order.map((_, i) => i) : order.map((_, i) => count - 1 - i)
  for (const i of at) {
    const to = i + by
    if (to < 0 || to >= count || !moving.has(order[i]) || moving.has(order[to])) continue
    ;[order[i], order[to]] = [order[to], order[i]]
  }
  return order
}
