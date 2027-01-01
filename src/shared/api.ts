// The bridge the preload script exposes to the renderer. Later tasks add members.
export interface StudioApi {}

declare global {
  interface Window {
    studio: StudioApi
  }
}
