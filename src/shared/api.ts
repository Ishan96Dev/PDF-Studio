export type Appearance = {
  mode: 'light' | 'dark' | 'system'
  accent: 'coral' | 'teal' | 'violet' | 'amber'
  density: 'comfortable' | 'compact'
  background: 'plain' | 'grain' | 'dots'
}

// The bridge the preload script exposes to the renderer. Later tasks add members.
export interface StudioApi {
  getAppearance(): Promise<Appearance>
  setAppearance(a: Appearance): Promise<void>
}

declare global {
  interface Window {
    studio: StudioApi
  }
}
