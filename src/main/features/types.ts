import type { BrowserWindow } from 'electron'

export type AreaContext = {
  // The window that asked.
  window: BrowserWindow | null
  // An event for the page that asked: window.studio.on(area, event, …).
  send(event: string, payload?: unknown): void
}

// One handler for each method of an area's API. The argument comes from the
// page, so it is unknown until checked.
export type Handlers<Api> = {
  [K in keyof Api]: Api[K] extends (value: never) => Promise<infer Result>
    ? (value: unknown, context: AreaContext) => Result | Promise<Result>
    : never
}
