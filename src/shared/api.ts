import type { FeatureApis } from './features'

export type PickKind = 'pdf' | 'images' | 'certificate'

export type Appearance = {
  mode: 'light' | 'dark' | 'system'
  accent: 'coral' | 'teal' | 'violet' | 'amber'
  density: 'comfortable' | 'compact'
  background: 'plain' | 'grain' | 'dots'
}

export type OpenedFile = { path: string; name: string; size: number; data: Uint8Array }

export type RecentFile = { path: string; name: string; openedAt: number }

// A file that could not be opened; the message is ready to show.
export type OpenFailure = { name: string; message: string }

export type OpenResult = { files: OpenedFile[]; errors: OpenFailure[] }

// A page's size in points.
export type Size = { w: number; h: number }

// The bridge the preload script exposes to the renderer. Each feature area adds
// its own methods under its name (see shared/features).
export interface StudioApi extends FeatureApis {
  getAppearance(): Promise<Appearance>
  setAppearance(a: Appearance): Promise<void>
  // openDialog and openDropped resolve with what opened; the rest goes to onOpenErrors.
  openDialog(): Promise<OpenedFile[]>
  openDropped(files: File[]): Promise<OpenedFile[]>
  openRecent(path: string): Promise<OpenedFile>
  listRecents(): Promise<RecentFile[]>
  // Drops a file that turned out not to be a readable PDF. Reads nothing.
  removeRecent(path: string): Promise<void>
  // Files from "Open with". Returns a function that stops listening.
  onOpenFiles(cb: (files: OpenedFile[]) => void): () => void
  // Files that could not be opened, from any route except openRecent, which rejects.
  onOpenErrors(cb: (errors: OpenFailure[]) => void): () => void
  // Asks where to save, suggesting the name made safe. Resolves with the path
  // written, or null if the user cancelled.
  saveAs(suggestedName: string, data: Uint8Array): Promise<string | null>
  // Opens a web or mail address outside the app; rejects anything else.
  openLink(url: string): Promise<void>
  toggleFullScreen(): Promise<void>
  // Puts a PNG on the clipboard; rejects anything else.
  copyImage(png: Uint8Array): Promise<void>
  // Printing goes one page at a time. Starts a job of this many pages; rejects
  // if one is under way.
  beginPrint(pageCount: number): Promise<string>
  // The next page, a JPEG, with its size in points.
  printPage(job: string, index: number, data: Uint8Array, size: Size): Promise<void>
  // Opens the system's print dialog once every page is in. False if cancelled.
  finishPrint(job: string): Promise<boolean>
  // How that dialog ended: false if the user cancelled there.
  printResult(job: string): Promise<boolean>
  // Stops a print that has not reached the system's dialog yet.
  cancelPrint(): Promise<void>

  // Writes a PDF back to a path the user opened or picked; rejects any other.
  save(path: string, data: Uint8Array): Promise<void>
  // Asks where to save a PDF, which may then be saved over. `beside` is the
  // path it came from, whose folder is suggested.
  saveDocumentAs(name: string, data: Uint8Array, beside?: string): Promise<string | null>
  // Asks where to save a file made from a document: pdf, docx, txt, md, csv,
  // json, png, jpg or webp. Resolves with the path, or null if cancelled.
  exportFile(name: string, data: Uint8Array, beside?: string): Promise<string | null>
  // Files for a tool to work on. They are not opened as documents; only a PDF may
  // be saved over. Failures go to onOpenErrors.
  pickFiles(kind: PickKind, multiple?: boolean): Promise<OpenedFile[]>
  pickDropped(files: File[], kind: PickKind): Promise<OpenedFile[]>
  // A token for a folder the user picks, or null.
  chooseFolder(): Promise<string | null>
  // Writes a new file there, numbering the name if it is taken.
  writeToFolder(token: string, name: string, data: Uint8Array): Promise<string>
  // Only for files written this run.
  showInFolder(path: string): Promise<void>
  copyText(text: string): Promise<void>
  // While true, closing the window asks the page first.
  setUnsaved(unsaved: boolean): Promise<void>
  onCloseRequest(cb: () => void): () => void
  closeWindow(): Promise<void>
  // Events a main-process feature sends. Returns a function that stops listening.
  on(area: keyof FeatureApis, event: string, cb: (payload: unknown) => void): () => void
  // True when run from source, for tests.
  testing: boolean
}

declare global {
  interface Window {
    studio: StudioApi
  }
}
