export type Appearance = {
  mode: 'light' | 'dark' | 'system'
  accent: 'coral' | 'teal' | 'violet' | 'amber'
  density: 'comfortable' | 'compact'
  background: 'plain' | 'grain' | 'dots'
}

export type OpenedFile = { path: string; name: string; size: number; data: Uint8Array }

export type RecentFile = { path: string; name: string; openedAt: number }

// The bridge the preload script exposes to the renderer. Later tasks add members.
export interface StudioApi {
  getAppearance(): Promise<Appearance>
  setAppearance(a: Appearance): Promise<void>
  openDialog(): Promise<OpenedFile[]>
  openDropped(files: File[]): Promise<OpenedFile[]>
  openRecent(path: string): Promise<OpenedFile>
  listRecents(): Promise<RecentFile[]>
  // Files from "Open with". Returns a function that stops listening.
  onOpenFiles(cb: (files: OpenedFile[]) => void): () => void
}

declare global {
  interface Window {
    studio: StudioApi
  }
}
