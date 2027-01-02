# PDF Studio Stage 2 (Pages, Convert, Batch) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add page organising, conversion (including PDF to Word), compression and batch work to PDF Studio, with undo, redo and saving.

**Architecture:** An open document holds its PDF bytes. Each edit is a pure function `bytes -> bytes` run in a Web Worker with `@cantoo/pdf-lib`; the session keeps a bounded history and reloads PDF.js from the new bytes. The main process stays the only place that writes files, and only to paths the user chose or opened.

**Tech Stack:** stage 1 stack, plus `@cantoo/pdf-lib` (moved to a shipped dependency, MIT) and `docx` (MIT).

**Spec:** `docs/superpowers/specs/2027-01-01-pdf-studio-design.md`

## Global Constraints

- Windows 10 (1809 or later) and 11, 64-bit. Own name, theme and artwork; nothing copied from PDF-OS.
- Permissive licences only; no AGPL or GPL. `THIRD-PARTY-NOTICES.md` lists what ships.
- Works offline. Nothing loads from a CDN.
- Source files are never overwritten without confirmation.
- No control that does nothing: a task or tool appears only when it works.
- Minimum window 1024×700; correct at 100% to 200% scaling; light, dark, forced colors.
- 4 px spacing grid; tokens only, no literal colors, spacing or radii. Use the components in `src/renderer/src/ui`.
- `contextIsolation`, `sandbox`, no `nodeIntegration`, CSP `default-src 'self'`, renderer served over `app://`. Every IPC argument is untrusted and the sender is checked.
- PDF content, names and metadata are untrusted; file names pass through `shared/fileName.ts`.
- A 1,000-page file stays responsive: long work runs in a worker, shows progress and can be cancelled.
- `.env` is never committed, opened or packaged.

## Review Focus

1. Editing a password-protected file: the edit works and the saved file stays protected unless the user removes the password (Task 1).
2. Deleting every page: refused with a message (Task 3).
3. A corrupt or locked file inside a merge or batch: that file is reported, the others finish (Tasks 4, 9).
4. Closing a tab or the window with unsaved changes: asks first (Task 1).
5. Two outputs with the same name: numbered, never silently overwritten (Tasks 5, 9).

---

### Task 1: Editing core, undo, redo, save

**Files:** Create `doc/history.ts`, `edit/worker.ts`, `edit/client.ts`, `edit/ops/index.ts`, `app/UnsavedDialog.tsx`; Modify `doc/session.ts`, `app/{TitleBar,TabBar,commands}`, `src/main/{ipc,files,index}.ts`, `src/shared/api.ts`, `package.json`. Test `tests/unit/history.test.ts`, `tests/unit/save.test.ts`, `tests/e2e/save.spec.ts`.

**Interfaces (produces):**
- `Session` gains `bytes: Uint8Array`, `password?: string`, `dirty: boolean`, `canUndo`, `canRedo`.
- `applyEdit(sessionId: string, op: EditOp, signal?: AbortSignal): Promise<void>`; `runOp(bytes, op, password?, signal?): Promise<Uint8Array>` (worker).
- `createHistory(initial: Uint8Array, limits?: {steps: number; bytes: number})` with `push`, `undo`, `redo`; defaults 30 steps and 256 MB; the current state is never dropped.
- `StudioApi.save(path: string, data: Uint8Array): Promise<void>` — main accepts only a path it opened or the user picked this run; `saveAs` as before.

- [ ] Write failing tests: undo/redo order; redo cleared by a new push; oldest dropped at the limits; `save` rejects a path main never opened, a relative path and a non-Uint8Array; a failed write leaves the old file intact; e2e: rotate a page (use a `rotatePages` op), Ctrl+Z, Ctrl+Y, Ctrl+S asks "Replace the original file?", Save As writes a new file, closing a dirty tab or window asks first, a protected file stays protected after saving.
- [ ] Implement; Ctrl+S, Ctrl+Shift+S, Ctrl+Z, Ctrl+Y. Undo, Redo and Save sit in the title bar when a document is open.
- [ ] Run `npm run typecheck`, `npm test`, `npm run e2e`; commit `add editing history and saving`.

### Task 2: Task rail and home cards

**Files:** Create `app/tasks.ts`; Modify `app/{Rail,Home,Workspace,commands}`. Test `tests/e2e/tasks.spec.ts`.

**Interfaces (produces):** `type TaskDef = {id: string; title: string; icon; Toolbar; Panel?; View?}`, `TASKS: TaskDef[]`, `useSessions` field `task`; `type HomeJob = {id; title; blurb; icon; accepts: 'one'|'many'|'images'; run(files: OpenedFile[]): void}`, `registerJob(job)`. Later tasks add entries.

- [ ] Write failing e2e: the rail switches between Read and Pages; Home shows large job cards that take a click or a dropped file; Ctrl+K lists every tool; cards and rail fit at 1024×700 and 200% scaling.
- [ ] Implement with Pages registered (its view arrives in Task 3: register it there). Cards appear only for registered jobs.
- [ ] Run all checks; screenshot Home and rail in light and dark and fix alignment; commit `add task rail and home jobs`.

### Task 3: Pages organiser

**Files:** Create `pages/{PagesView,PagesToolbar,selection}.tsx?`, `edit/ops/pages.ts`. Test `tests/unit/page-ops.test.ts`, `tests/e2e/pages.spec.ts`.

**Interfaces (produces):** ops `{type:'rotatePages', pages:number[], by:90|180|270}`, `{type:'deletePages', pages}`, `{type:'reorder', order:number[]}`, `{type:'duplicate', pages}`, `{type:'insert', at:number, source:Uint8Array, password?}`, `{type:'insertBlank', at, size}`; `extractPages(bytes, pages): Promise<Uint8Array>`. Pages are 1-based.

- [ ] Write failing tests for each op on generated fixtures (page count and text order); deleting all pages rejects "A PDF needs at least one page."; e2e: click, Ctrl and Shift select, drag to reorder, keyboard move (Alt+arrows), delete, undo, extract saves a new file.
- [ ] Implement a lazy thumbnail grid with a size slider. Register the Pages task.
- [ ] Run all checks; commit `add page organiser`.

### Task 4: Crop, resize, split, merge

**Files:** Create `pages/{CropDialog,ResizeDialog,SplitDialog,MergeView}.tsx`, `edit/ops/{crop,split,merge}.ts`, `src/main/folder.ts`. Test `tests/unit/split-merge.test.ts`, `tests/e2e/merge.spec.ts`.

**Interfaces (produces):** `{type:'crop', pages, box:{left,top,right,bottom}}` (points, trimmed from each edge, respecting page rotation), `{type:'resize', pages, size, mode:'fit'|'keep'}`; `splitPlan(pageCount, by: {every:number}|{ranges:string}|{maxBytes:number}|{bookmarks:true}, marks?): number[][]`; `merge(inputs: {name; bytes; password?}[]): Promise<{bytes; failed: {name; message}[]}>`; `StudioApi.chooseFolder(): Promise<string|null>` (a token), `writeToFolder(token, name, data): Promise<string>` (sanitised, never overwrites, numbers duplicates).

- [ ] Write failing tests: split by every/ranges/size/bookmarks; merge keeps order and reports a corrupt input; `writeToFolder` rejects an unknown token and a name with path parts, and numbers a clash.
- [ ] Implement; register the Merge and Split home jobs; merge list reorders by drag and keyboard.
- [ ] Run all checks; commit `add crop, resize, split and merge`.

### Task 5: Images, text and picture export

**Files:** Create `convert/{ConvertView,imagesToPdf,pdfToImages,pdfToText,extractImages}.ts(x)`. Test `tests/unit/convert.test.ts`, `tests/e2e/convert.spec.ts`.

**Interfaces (produces):** `imagesToPdf(images:{name;bytes}[], o:{page:'fit'|'a4'|'letter'; margin:number}): Promise<Uint8Array>` (JPEG, PNG, WebP; EXIF orientation applied), `pdfToImages(doc, pages, o:{format:'png'|'jpeg'; dpi:72|150|300}, onPage, signal)`, `pdfToText(doc, pages, signal): Promise<string>`, `extractImages(doc, pages, signal)`. `StudioApi.openImages(): Promise<OpenedFile[]>` with the stage 1 size cap.

- [ ] Write failing tests: 3 images give 3 pages of the right size; a 2-page export writes 2 numbered files; text export keeps page order; a file without images says so; a non-image renamed `.png` is reported by name.
- [ ] Implement; register the Convert task and the Images to PDF home job.
- [ ] Run all checks; commit `add image and text conversion`.

### Task 6: PDF to Word

**Files:** Create `convert/word/{layout,docx,PdfToWord}.ts(x)`. Test `tests/unit/word-layout.test.ts`, `tests/e2e/word.spec.ts`.

**Interfaces (produces):** `analysePage(items: TextItem[], size): Block[]` where `Block = {kind:'heading'; level:1|2|3; runs} | {kind:'paragraph'; runs; align} | {kind:'table'; rows: string[][]} | {kind:'image'; bytes; w; h}`; `toDocx(pages: Block[][]): Promise<Uint8Array>`.

- [ ] Write failing tests on positioned text items: wrapped lines join into one paragraph, a trailing hyphen is rejoined, larger type becomes a heading, three aligned columns over three rows become a table, two text columns read left column first, bold and italic survive; the .docx unzips and contains the text and one image. A scanned file says "This file has no text to convert. Scan text recognition arrives in a later update."
- [ ] Implement with `docx`; progress and Cancel; register the PDF to Word home job. The screen says complex layouts will differ.
- [ ] Run all checks; commit `add pdf to word`.

### Task 7: Compress and grayscale

**Files:** Create `convert/{compress,grayscale,CompressDialog}.ts(x)`, `edit/ops/compress.ts`. Test `tests/unit/compress.test.ts`.

**Interfaces (produces):** `compress(bytes, level:'light'|'balanced'|'strong', recode, onProgress, signal): Promise<{bytes; before; after}>`; `grayscale(doc, o, onProgress, signal): Promise<Uint8Array>`.

- [ ] Write failing tests: output opens with the same page count and text; strong is smaller than balanced on an image-heavy fixture; if output is not smaller the original is kept and the user is told; images with transparency keep it.
- [ ] Implement: light rewrites structure only; balanced and strong also downsample and re-encode images (150 and 96 dpi). Grayscale draws pages as pictures at 150 dpi; the dialog says text will no longer be selectable before running. Register the Compress home job; show before and after sizes.
- [ ] Run all checks; commit `add compress and grayscale`.

### Task 8: Watermark and page numbers

**Files:** Create `edit/ops/stamp.ts`, `pages/{WatermarkDialog,NumbersDialog}.tsx`. Test `tests/unit/stamp.test.ts`.

**Interfaces (produces):** `{type:'watermark', pages, text?|image?, opacity, angle, size, color, position}`, `{type:'pageNumbers', pages, format:'n'|'page n'|'n of N', position, start, size, color}`.

- [ ] Write failing tests: text appears on exactly the chosen pages; numbering starts at `start`; rotated and cropped pages place it inside the visible area; characters the standard font cannot draw are refused with a message naming them.
- [ ] Implement with live preview on page 1.
- [ ] Run all checks; commit `add watermark and page numbers`.

### Task 9: Batch and password

**Files:** Create `batch/{BatchView,run}.ts(x)`, `edit/ops/protect.ts`. Test `tests/unit/batch.test.ts`, `tests/e2e/batch.spec.ts`.

**Interfaces (produces):** `runBatch(files, action, write, onItem, signal): Promise<ItemResult[]>` where `ItemResult = {name; status:'done'|'failed'|'skipped'; message?; output?}`; actions compress, to Word, to text, to images, watermark, page numbers, set password (AES-256).

- [ ] Write failing tests: one corrupt and one locked file fail with reasons and the rest finish; Cancel marks the remainder skipped; outputs never overwrite inputs; a password-set output opens only with that password.
- [ ] Implement one file at a time; per-file rows with status and "Show in folder" (`StudioApi.showInFolder(path)` limited to files written this run). Register the Batch task.
- [ ] Run all checks; commit `add batch processing`.

### Task 10: Installer and verification

**Files:** Modify `package.json` (0.2.0), `README.md`, `THIRD-PARTY-NOTICES.md`. Test `tests/e2e/layout.spec.ts`.

- [ ] Extend the layout test to Pages, Convert, Batch and Home at 1024×700 and 1600×900, light and dark, 150% and 200%; inspect every screenshot.
- [ ] `npm run typecheck`, `npm test`, `npm run e2e`, `npm run dist`; `npx asar list` shows no `.env`.
- [ ] Install per user, launch, run a merge and a PDF to Word in the installed app, uninstall.
- [ ] Commit `release stage 2 installer`.
