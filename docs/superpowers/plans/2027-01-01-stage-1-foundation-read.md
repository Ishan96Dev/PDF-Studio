# PDF Studio Stage 1 (Foundation and Read) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An installable Windows app with PDF Studio's theme and component set that opens and reads PDFs.

**Architecture:** Electron main process owns files, dialogs and settings; a typed preload bridge exposes them to a sandboxed React renderer. PDF.js renders in the renderer. Pure logic (search, layout, recents) lives in plain TypeScript modules tested with Vitest; app flows are tested with Playwright driving the built app.

**Tech Stack:** Electron 45, electron-vite 6, Vite 8, React 19, TypeScript 7, pdfjs-dist 6.5, Radix UI, react-day-picker 10, cmdk, zustand 5, lucide-react, Vitest 5, Playwright 1.66, electron-builder 26 (NSIS), @cantoo/pdf-lib (test fixtures).

**Spec:** `docs/superpowers/specs/2027-01-01-pdf-studio-design.md`

Stages 2 to 5 get their own plans once the previous stage is installed and tried.

## Global Constraints

- Windows 10 (1809 or later) and 11, 64-bit. Node >= 22.13.
- `productName` "PDF Studio", `appId` "com.pdfstudio.app". No PDF-OS name, code or artwork.
- Permissive licenses only (MIT, Apache, BSD, ISC, OFL for fonts). No AGPL or GPL.
- Works offline. No telemetry, accounts or auto-update. PDF.js worker, cMaps and standard fonts are bundled; nothing loads from a CDN.
- Source files are never overwritten without confirmation.
- No control that does nothing: tasks other than Read stay hidden.
- Minimum window 1024×700; correct at 100% to 200% display scaling.
- 4 px spacing grid; components use tokens only, no literal colors, spacing or radii.
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, CSP with `default-src 'self'`.
- `.env` is never committed. Stage 1 does not read it.

## Review Focus

1. Zero-byte, corrupt or renamed non-PDF file: a clear message, no blank tab, other tabs unaffected (test in Task 6).
2. 1,000-page file: stays responsive, only pages near the view are rendered (Task 8).
3. "Open with" on a path with spaces and non-ASCII characters while the app is running: opens as a tab in the existing window (Task 5).
4. Scanned PDF with no text: Find and word count say there is no searchable text (Task 11).
5. Invalid or zero-length-matching pattern (`(`, `a*`): inline error or finite results, never a freeze (Task 11).

## File Structure

```
src/main/       index.ts (window, lifecycle), files.ts, recents.ts, settings.ts, ipc.ts, print.ts
src/preload/    index.ts
src/shared/     api.ts (types shared by all three)
src/renderer/src/
  theme/        tokens.css, theme.ts
  ui/           one component per file, plus index.ts
  app/          App.tsx, Home.tsx, Workspace.tsx, TitleBar.tsx, Rail.tsx, commands.ts
  doc/          session.ts, pdfjs.ts
  view/         PageView.tsx, PageCanvas.tsx, layout.ts, PageBar.tsx, Rulers.tsx, tools.ts
  panels/       SidePanel.tsx, Thumbnails.tsx, Bookmarks.tsx, Layers.tsx, Attachments.tsx, RightPanel.tsx
  read/         search.ts, Find.tsx, Properties.tsx, stats.ts
tests/          unit/, e2e/, fixtures/make-fixtures.ts
build/          icon.ico
electron-builder.yml
```

---

### Task 1: Scaffold and secure window

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/shared/api.ts`, `src/renderer/index.html`, `src/renderer/src/main.tsx`, `src/renderer/src/app/{App,TitleBar}.tsx`
- Test: `tests/e2e/shell.spec.ts`

**Interfaces:**
- Produces: `window.studio: StudioApi` (declared in `src/shared/api.ts`, grown by later tasks); scripts `dev`, `build`, `typecheck`, `test`, `e2e`, `dist`.

- [ ] **Step 1:** Create branch `stage-1-read`; commit the spec, this plan and `.gitignore`. Confirm `git status` does not list `.env`.
- [ ] **Step 2:** Add `package.json` with the Tech Stack dependencies and scripts; `npm install`.
- [ ] **Step 3:** Write the failing test.

```ts
test('window is secure and titled', async () => {
  const app = await electron.launch({ args: ['.'] })
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('PDF Studio')
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined')
  expect(await page.evaluate(() => typeof (window as any).studio)).toBe('object')
  const min = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getMinimumSize())
  expect(min).toEqual([1024, 700])
  await app.close()
})
```

- [ ] **Step 4:** Run `npm run build && npm run e2e`. Expected: FAIL.
- [ ] **Step 5:** Implement the window: `titleBarStyle: 'hidden'` with `titleBarOverlay` (keeps Windows 11 snap layouts), a draggable `TitleBar`, the security settings from Global Constraints, navigation and `window.open` denied.
- [ ] **Step 6:** Run `npm run typecheck && npm run build && npm run e2e`. Expected: PASS.
- [ ] **Step 7:** Commit `scaffold secure electron shell`.

### Task 2: Theme and settings

**Files:**
- Create: `src/renderer/src/theme/{tokens.css,theme.ts}`, `src/main/settings.ts`, `src/main/ipc.ts`
- Test: `tests/unit/theme.test.ts`, `tests/unit/settings.test.ts`

**Interfaces:**
- Produces:
  - `type Appearance = { mode: 'light'|'dark'|'system'; accent: 'coral'|'teal'|'violet'|'amber'; density: 'comfortable'|'compact'; background: 'plain'|'grain'|'dots' }`
  - `readSettings(file: string): Appearance`, `writeSettings(file: string, value: Appearance): void`
  - `StudioApi.getAppearance(): Promise<Appearance>`, `StudioApi.setAppearance(a: Appearance): Promise<void>`
  - `applyAppearance(a: Appearance, systemDark: boolean): void` sets `data-theme`, `data-accent`, `data-density`, `data-bg` on `<html>`
  - `contrast(hexA: string, hexB: string): number`

Tokens: light `--bg #FAF7F2`, `--surface #FFFFFF`, `--text #2B2A28`, `--accent #C2412D`, `--on-accent #FFFFFF`; dark `--bg #1E1D1B`, `--surface #292826`, `--text #F2EEE7`, `--accent #F27A66`, `--on-accent #1E1D1B`. Spacing `--s1`…`--s8` = 4 to 32 px; radii 6, 10, 14 px; font `"Segoe UI Variable", "Inter Variable", "Segoe UI", sans-serif`; transitions 120 ms, zero under `prefers-reduced-motion`.

- [ ] **Step 1:** Write failing tests: for every mode and accent, `contrast(text, surface) >= 4.5` and `contrast(onAccent, accent) >= 4.5` (parse `tokens.css`); `readSettings` on a missing or corrupt file returns `{mode:'system',accent:'coral',density:'comfortable',background:'plain'}`; write then read round-trips; an unknown accent value falls back to `coral`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Settings are JSON in `app.getPath('userData')`. IPC handlers reject values outside the types.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `add theme tokens and appearance settings`.

### Task 3: Form controls

**Files:**
- Create: `src/renderer/src/ui/{Button,IconButton,TextInput,NumberInput,SearchBox,Checkbox,RadioGroup,Toggle,Slider,ColorPicker}.tsx`, matching CSS modules, `ui/index.ts`
- Test: `tests/unit/controls.test.tsx`

**Interfaces:**
- Produces: all controlled, each accepts `label: string` and `disabled?: boolean`.
  - `Button {variant?:'primary'|'secondary'|'ghost'; icon?; onClick}`, `IconButton {icon; label; pressed?; onClick}`
  - `TextInput|SearchBox {value:string; onChange(v:string); error?:string}`
  - `NumberInput {value:number; onChange(v:number); min; max; step?}`
  - `Checkbox|Toggle {checked:boolean; onChange(v:boolean)}`
  - `RadioGroup {value:string; onChange(v:string); options:{value;label}[]}`
  - `Slider {value:number; onChange(v:number); min; max}`, `ColorPicker {value:string; onChange(hex:string); swatches:string[]}`

- [ ] **Step 1:** Write failing tests: each control is found by its accessible name; Space toggles Checkbox and Toggle and fires `onChange(true)`; `NumberInput` with min 1 max 10 commits `10` for typed `99` and keeps the old value for `abc` on blur; disabled controls fire nothing; `TextInput` with `error` sets `aria-invalid` and shows the text.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement on Radix primitives. Control height 36 px comfortable, 30 px compact; visible focus ring in `--accent`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `add form controls`.

### Task 4: Overlay controls, date picker, command palette

**Files:**
- Create: `ui/{Select,DropdownMenu,ContextMenu,Dialog,Tooltip,Toast,Tabs,ProgressBar,DatePicker,CommandPalette}.tsx`, `app/Gallery.tsx`
- Test: `tests/unit/overlays.test.tsx`

**Interfaces:**
- Consumes: Task 3 controls.
- Produces:
  - `Select {label; value; onChange; options:{value;label}[]}`
  - `DropdownMenu|ContextMenu {trigger; items: MenuItem[]}` where `type MenuItem = {id;label;icon?;shortcut?;disabled?;run():void} | 'separator'`
  - `Dialog {open; onClose; title; children; actions}`, `toast(message: string, kind?: 'info'|'success'|'error'): void`
  - `DatePicker {label; value: Date|null; onChange(d: Date|null)}` (popover calendar with month and year dropdowns)
  - `CommandPalette {open; onClose; commands: Command[]}` where `type Command = {id;title;keywords?:string[];run():void}`

`DatePicker` is unused until stage 3; it appears only in the Gallery.

- [ ] **Step 1:** Write failing tests: Select opens and picks by keyboard; Escape closes Dialog, menu and palette and returns focus to the trigger; DatePicker selecting 15 January 2027 calls `onChange` with that local date; typing `thumb` in the palette leaves only "Show thumbnails" and Enter runs it.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement with Radix, react-day-picker and cmdk. `Gallery` renders every control and is reachable only when `import.meta.env.DEV`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Run `npm run dev`, open the Gallery, screenshot light and dark, fix alignment and padding faults.
- [ ] **Step 5:** Commit `add overlay controls`.

### Task 5: Files, recents, "Open with"

**Files:**
- Create: `src/main/{files,recents}.ts`; Modify: `src/main/{index,ipc}.ts`, `src/preload/index.ts`, `src/shared/api.ts`
- Test: `tests/unit/files.test.ts`, `tests/e2e/open.spec.ts`

**Interfaces:**
- Produces:
  - `type OpenedFile = { path: string; name: string; size: number; data: Uint8Array }`
  - `StudioApi.openDialog(): Promise<OpenedFile[]>`, `openDropped(files: File[]): Promise<OpenedFile[]>` (uses `webUtils.getPathForFile`), `openRecent(path): Promise<OpenedFile>`, `listRecents(): Promise<{path;name;openedAt:number}[]>`, `onOpenFiles(cb:(files:OpenedFile[])=>void): () => void`
  - `pdfPathsFromArgv(argv: string[]): string[]`, `addRecent(list, path, now): list`

- [ ] **Step 1:** Write failing tests: `pdfPathsFromArgv(['app.exe','--flag','C:\\My Docs\\résumé ü.PDF','note.txt'])` returns only the PDF path; `addRecent` moves a repeat to the front and caps at 12; e2e: launching a second instance with a copy of a fixture named `spaced résumé.pdf` leaves one window showing a tab with that name; a recent whose file was deleted shows an error toast and is removed.
- [ ] **Step 2:** Run `npm test && npm run e2e`. Expected: FAIL.
- [ ] **Step 3:** Implement with `requestSingleInstanceLock` and `second-instance`. `openRecent` accepts only paths already in the recents list.
- [ ] **Step 4:** Run both. Expected: PASS (the tab assertion goes green with Task 6; mark it `test.fixme` until then).
- [ ] **Step 5:** Commit `add file opening and recents`.

### Task 6: Document sessions, home and workspace

**Files:**
- Create: `doc/{pdfjs,session}.ts`, `app/{Home,Workspace,Rail}.tsx`, `app/commands.ts`, `tests/fixtures/make-fixtures.ts`
- Test: `tests/unit/session.test.ts`, `tests/e2e/documents.spec.ts`

**Interfaces:**
- Consumes: `OpenedFile`, Task 4 controls.
- Produces:
  - `type Session = { id; name; path; size; doc: PDFDocumentProxy; page: number; zoom: number|'fit-width'|'fit-page'; rotation: 0|90|180|270; layout: 'scroll'|'single'|'two'; tool: 'select'|'hand'|'snapshot'; night: boolean; reader: boolean }`
  - zustand `useSessions`: `{ sessions: Session[]; activeId: string|null; open(file: OpenedFile): Promise<void>; close(id): void; update(id, patch: Partial<Session>): void }`
  - `loadPdf(data: Uint8Array, askPassword:(retry:boolean)=>Promise<string|null>): Promise<PDFDocumentProxy>`
  - `useCommands(): Command[]`
- Fixtures (generated, own invented content): `sample-lease.pdf` (6 pages with outline, layers, one attachment, form, text), `locked.pdf` (password `studio`), `scanned.pdf` (image only), `long.pdf` (1,000 pages), `empty.pdf` (0 bytes), `corrupt.pdf`, `fake.pdf` (a PNG renamed).

- [ ] **Step 1:** Write failing tests: `empty.pdf`, `corrupt.pdf` and `fake.pdf` each show "This file isn't a readable PDF." in a toast, add no tab and leave an open tab working; `locked.pdf` prompts, says "Wrong password" on retry, opens with `studio`, and Cancel adds no tab; opening the same path twice focuses the existing tab; closing calls `doc.destroy()`.
- [ ] **Step 2:** Run `npm test && npm run e2e`. Expected: FAIL.
- [ ] **Step 3:** Implement. Home: one Read card, Open button, recents, drop target over the whole window. Workspace: tabs, rail with Read only, three columns; side panels collapse below 1200 px. Ctrl+O, Ctrl+W, Ctrl+K. Include an Appearance dialog built from Task 2 and 3 parts.
- [ ] **Step 4:** Run both, including the Task 5 test with `fixme` removed. Expected: PASS.
- [ ] **Step 5:** Commit `add document sessions, home and workspace`.

### Task 7: Page geometry

**Files:**
- Create: `view/layout.ts`
- Test: `tests/unit/layout.test.ts`

**Interfaces:**
- Produces:
  - `type Size = {w:number;h:number}`, `type Box = {page:number;x:number;y:number;w:number;h:number}`
  - `layoutPages(sizes: Size[], mode: Session['layout'], scale: number, gap: number, current: number): Box[]`
  - `fitScale(page: Size, viewport: Size, fit: 'fit-width'|'fit-page', mode: Session['layout']): number`
  - `visiblePages(boxes: Box[], scrollTop: number, viewportH: number, overscan: number): number[]`
  - `clampZoom(z: number): number` (0.1 to 8)

- [ ] **Step 1:** Write failing tests: `scroll` stacks pages centered with `gap`; `single` returns only `current`; `two` pairs 1–2, 3–4 and leaves an odd last page alone; mixed page sizes do not overlap; `visiblePages` over 1,000 equal pages with overscan 1 returns at most 5; `clampZoom(20) === 8`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement as pure functions (CSS pixels, 96/72 points-to-pixels applied by the caller through `scale`).
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `add page layout maths`.

### Task 8: Page view, page bar, rulers, view modes

**Files:**
- Create: `view/{PageView,PageCanvas,PageBar,Rulers}.tsx`, `app/ReadToolbar.tsx`
- Test: `tests/e2e/view.spec.ts`

**Interfaces:**
- Consumes: Task 7, `useSessions`.
- Produces: `PageView {sessionId}`; each page element has `data-page="n"` and holds canvas, text layer and link layer; `scrollToPage(sessionId: string, page: number): void`.

- [ ] **Step 1:** Write failing tests on `long.pdf`: fewer than 10 canvases exist after opening and after jumping to page 900 via the page box; `0`, `1001` and `x` in the page box leave a valid page; Ctrl and + changes the percentage; Two pages shows two boxes side by side; rotate swaps width and height.
- [ ] **Step 2:** Run `npm run e2e`. Expected: FAIL.
- [ ] **Step 3:** Implement. Render at `devicePixelRatio`, cancel stale render tasks, cap canvas area at 16 megapixels. Toolbar: Select, Hand, Copy as picture, Scroll, One page, Two pages, Rotate, Reader view (text reflowed in one column), Night paper (inverted page colors), Properties, Print; add each button in the task that makes it work. Page bar: previous, next, page box, zoom, fit, full screen (F11). Inch or mm rulers with a unit toggle. Links: internal jump; `http`, `https`, `mailto` ask before `shell.openExternal`, other schemes ignored.
- [ ] **Step 4:** Run `npm run e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `add page view and view modes`.

### Task 9: Select, hand and copy as picture

**Files:**
- Create: `view/tools.ts`; Modify: `view/PageView.tsx`, `src/main/ipc.ts`, `src/shared/api.ts`
- Test: `tests/unit/tools.test.ts`, `tests/e2e/tools.spec.ts`

**Interfaces:**
- Produces: `rectFromDrag(a:{x,y}, b:{x,y}, bounds: Size): {x,y,w,h}|null` (null under 4 px), `StudioApi.copyImage(png: Uint8Array): Promise<void>`.

- [ ] **Step 1:** Write failing tests: a backwards drag normalizes; a drag past the page edge clamps; a 2 px drag returns null; e2e: hand drag scrolls, snapshot drag leaves a non-empty image on the clipboard, selected text copies.
- [ ] **Step 2:** Run both test commands. Expected: FAIL.
- [ ] **Step 3:** Implement; V, H and S shortcuts, ignored while typing in an input.
- [ ] **Step 4:** Run both. Expected: PASS.
- [ ] **Step 5:** Commit `add select, hand and snapshot tools`.

### Task 10: Thumbnails, bookmarks, layers, attachments

**Files:**
- Create: `panels/{SidePanel,Thumbnails,Bookmarks,Layers,Attachments}.tsx`; Modify: `src/main/{files,ipc}.ts`
- Test: `tests/unit/safe-name.test.ts`, `tests/e2e/panels.spec.ts`

**Interfaces:**
- Consumes: `scrollToPage`, `PageCanvas`.
- Produces: `safeFileName(name: string): string`, `StudioApi.saveAs(suggestedName: string, data: Uint8Array): Promise<string|null>`.

- [ ] **Step 1:** Write failing tests: `safeFileName('..\\..\\evil.exe') === 'evil.exe'`, reserved name `CON.txt` becomes `_CON.txt`, empty becomes `attachment`; e2e on `sample-lease.pdf`: 6 thumbnails, clicking the third goes to page 3, a bookmark jumps, toggling a layer redraws the page, the attachment is listed; a file with none shows an empty-state sentence in each panel.
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement; thumbnails render lazily. Attachments are only saved through the system dialog, never opened or run.
- [ ] **Step 4:** Run both. Expected: PASS.
- [ ] **Step 5:** Commit `add side panels`.

### Task 11: Find, word count, properties

**Files:**
- Create: `read/{search,stats}.ts`, `read/{Find,Properties}.tsx`, `panels/RightPanel.tsx`
- Test: `tests/unit/search.test.ts`, `tests/e2e/find.spec.ts`

**Interfaces:**
- Produces:
  - `type SearchOptions = {wholeWord:boolean; matchCase:boolean; pattern:boolean}`
  - `type Match = {page:number; start:number; end:number}`
  - `findMatches(pages: string[], query: string, o: SearchOptions, limit?: number): {matches: Match[]; error?: string; truncated: boolean}` (default limit 5000)
  - `countWords(pages: string[]): number`

- [ ] **Step 1:** Write failing tests:

```ts
const o = { wholeWord: false, matchCase: false, pattern: false }
expect(findMatches(['Rent rent parent'], 'rent', o).matches).toHaveLength(3)
expect(findMatches(['Rent rent parent'], 'rent', { ...o, wholeWord: true }).matches).toHaveLength(2)
expect(findMatches(['Rent rent'], 'Rent', { ...o, matchCase: true }).matches).toHaveLength(1)
expect(findMatches(['a.b axb'], 'a.b', o).matches).toHaveLength(1)
expect(findMatches(['x'], '(', { ...o, pattern: true }).error).toBe("That pattern isn't valid.")
expect(findMatches(['bbb'], 'a*', { ...o, pattern: true }).matches).toHaveLength(0)
expect(countWords(['one two\nthree', ''])).toBe(3)
```

Plus e2e: on `scanned.pdf` both Find and Count words show "No searchable text in this file."; on the lease, Enter and Shift+Enter move between highlighted matches; Properties lists name, size, pages, title, author, dates and PDF version.

- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement. Zero-length matches are skipped. Patterns run in a Web Worker terminated after 2 s with "That pattern takes too long." Ctrl+F focuses the box.
- [ ] **Step 4:** Run both. Expected: PASS.
- [ ] **Step 5:** Commit `add find, word count and properties`.

### Task 12: Print

**Files:**
- Create: `src/main/print.ts`, `app/PrintDialog.tsx`, `read/pageRange.ts`
- Test: `tests/unit/pageRange.test.ts`

**Interfaces:**
- Produces: `parsePageRange(text: string, pageCount: number): number[] | null`, `StudioApi.print(pages: Uint8Array[], sizes: Size[]): Promise<boolean>`.

- [ ] **Step 1:** Write failing tests: `('1-3,5', 6)` gives `[1,2,3,5]`; `''` gives all pages; `'3-1'`, `'0'`, `'7'`, `'a'` give `null`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement: rasterize chosen pages at 200 dpi in the renderer, load them into a hidden window and call `webContents.print` so the Windows print dialog appears; show a progress bar with Cancel.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Print the lease to "Microsoft Print to PDF" and check 6 correct pages.
- [ ] **Step 5:** Commit `add printing`.

### Task 13: Installer and verification

**Files:**
- Create: `electron-builder.yml`, `build/icon.ico` (original artwork), `THIRD-PARTY-NOTICES.md`; Modify: `README.md`
- Test: `tests/e2e/layout.spec.ts`

**Interfaces:**
- Produces: `release/PDF-Studio-Setup-0.1.0.exe`.

- [ ] **Step 1:** Write the failing test: at 1024×700 and 1600×900, in light and dark, Home and Workspace have no horizontal page scroll and no toolbar button outside the window; screenshots are saved.
- [ ] **Step 2:** Run `npm run e2e`. Fix layout faults until it passes, then inspect every screenshot for alignment and padding. Repeat at 150% and 200% scaling with `--force-device-scale-factor`.
- [ ] **Step 3:** Configure NSIS: `oneClick: false`, choose folder, per-user by default, desktop and Start menu shortcuts, `.pdf` file association (offered, not forced as default), uninstaller. Exclude `.env` and tests from the package.
- [ ] **Step 4:** Run `npm run typecheck && npm test && npm run e2e && npm run dist`. Expected: all pass, installer exists. `npx asar list` on the package shows no `.env`.
- [ ] **Step 5:** Install, launch from the Start menu, "Open with" a PDF, print, uninstall. Record in the README that Windows 10 is untested.
- [ ] **Step 6:** Commit `add windows installer`.
