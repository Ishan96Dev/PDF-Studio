// Which side panels are shown, and what the right one is showing.
import { create } from 'zustand'

// Below this width the side panels start collapsed.
export const WIDE = '(min-width: 1200px)'

// 'task' is the chosen task's own panel.
export type RightTab = 'task' | 'find' | 'properties' | 'options'

// What the user chose, kept while moving between tabs.
export const usePanelChoice = create<{
  side?: boolean
  options?: boolean
  tab: RightTab
  // The find box is to take the keys.
  focusFind: boolean
  // Find opened the panel, so leaving Find closes it again.
  openedByFind: boolean
}>(() => ({ tab: 'properties', focusFind: false, openedByFind: false }))

const optionsShown = (): boolean => usePanelChoice.getState().options ?? window.matchMedia(WIDE).matches

export function showFind(): void {
  const { openedByFind } = usePanelChoice.getState()
  usePanelChoice.setState({ options: true, tab: 'find', focusFind: true, openedByFind: openedByFind || !optionsShown() })
}

export function leaveFind(): void {
  if (usePanelChoice.getState().openedByFind) usePanelChoice.setState({ options: false, openedByFind: false })
}

export function showProperties(): void {
  usePanelChoice.setState({ options: true, tab: 'properties', openedByFind: false })
}

// The toolbar's button: shows Properties, or puts the panel away if it is there.
export function toggleProperties(): void {
  if (optionsShown() && usePanelChoice.getState().tab === 'properties') usePanelChoice.setState({ options: false })
  else showProperties()
}
