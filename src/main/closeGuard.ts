// A window with unsaved changes asks its page before closing.
import type { BrowserWindow } from 'electron'

const unsaved = new WeakSet<BrowserWindow>()

export function setUnsaved(window: BrowserWindow, value: unknown): void {
  if (value === true) unsaved.add(window)
  else unsaved.delete(window)
}

export const hasUnsaved = (window: BrowserWindow): boolean => unsaved.has(window)
