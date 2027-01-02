import { create } from 'zustand'

export const usePanelTab = create<{ tab: 'summarize' | 'ask' }>(() => ({ tab: 'summarize' }))
