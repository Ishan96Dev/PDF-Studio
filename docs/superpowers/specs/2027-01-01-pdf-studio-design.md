# PDF Studio: design

Date: 2027-01-01. Status: awaiting approval.

Items marked **(my call)** were chosen by the designer, not requested. Change any of them.

## Intent

A modern Windows 10 and 11 PDF toolkit, installed by a setup `.exe`, with the feature breadth of PDF-OS (a web PDF toolkit shown in screenshots) plus more tools, in its own name, theme and styling. PDF work happens on the PC. Polish matters: consistent alignment, padding, spacing and modern controls.

## Goals

- All 12 task areas, plus the added tools below, including AI Summarize and Ask.
- Setup wizard with Start menu and desktop shortcuts, uninstaller, and "Open with" for `.pdf`.
- Own component set: dropdown, dropdown menu, context menu, checkbox, radio, text input, number input, search box, toggle, slider, date picker with calendar, color picker, tabs, dialog, toast, tooltip, progress bar, command palette (Ctrl+K).
- Keyboard use, visible focus, readable contrast, correct layout at 100% to 200% display scaling and down to 1024×700.

## Non-goals

- Copying PDF-OS branding, code or artwork.
- Accounts, cloud storage, telemetry, auto-update **(my call)**.
- macOS, Linux or mobile.
- Paragraph reflow when editing existing text.

## Anti-goals

- A "redaction" or "blur" whose hidden content can still be recovered.
- Any document content leaving the PC without the user asking.
- A tool button that does nothing. Unfinished tools stay hidden until their stage ships.

## Constraints

- Windows 10 (1809 or later) and 11, 64-bit.
- Source files are never overwritten without confirmation.
- Permissively licensed libraries only (MIT, Apache, BSD) **(my call)**. This keeps the app free to close-source or sell. It rules out MuPDF (AGPL).
- The installer is unsigned, so Windows SmartScreen will warn on first run. Removing the warning needs a paid code-signing certificate **(my call: skip for now)**.

## Approaches

| Option | Gain | Cost |
|---|---|---|
| **A. Electron + React (chosen)** | Full styling control, mature PDF libraries, easy installer | About 100 MB download, more memory |
| B. Tauri + React | Much smaller app | Needs Rust (not installed); heavier PDF work is harder |
| C. C# WinUI 3 | Most native Windows feel | Harder to restyle; fewer free PDF libraries for editing |

The user picked A, for a modern look and feature breadth.

## Look

- Name: **PDF Studio**.
- Warm off-white and charcoal with a coral accent; light, dark and follow-system. An appearance panel changes accent, density and page background.
- Sans-serif type (Segoe UI Variable, with a bundled fallback), rounded cards, soft shadows, short transitions, reduced-motion respected.
- 4 px spacing grid. All spacing, radius and color values come from shared tokens.
- Custom title bar with native window controls, so Windows 11 snap layouts work.

## Layout

- **Home:** large task cards, recent files, search, drag and drop onto the window or a card.
- **Workspace:** task rail (left); thumbnails, bookmarks, layers and attachments panel; toolbar above the page; page view with rulers; options panel (right); page and zoom bar (bottom). Multiple open files as tabs. Panels collapse on narrow windows.
- Undo, redo, Save and Save As apply to every editing tool.

## Features by stage

Each stage ends with a setup `.exe` that installs and runs. Read's tools come from the screenshot; the tool lists for the other tasks are **(my call)**.

**1. Foundation and Read:** app shell, theme, components, installer; open files (including password-protected), select, hand, copy as picture, scroll / one page / two pages, zoom, rotate view, reader view, night paper, properties, find (whole word, match case, pattern), word count, thumbnails, bookmarks, layers, attachments, print.

**2. Pages, Convert, Batch:**
- Pages: reorder, rotate, delete, extract, insert, duplicate, crop, resize, split (by range, size or bookmark), merge.
- Convert: images to PDF, PDF to images, PDF to Word, PDF to text, compress (three levels), grayscale, extract images.
- Batch: run compress, convert, watermark, page numbers (these two arrive here) or password on many files, with per-file results.

**3. Comment, Fill & sign, Measure:**
- Comment: highlight, underline, strikethrough, note, text box, pen, shapes, arrows, stamps (with date picker), reply, delete.
- Fill & sign: form fields, free text, checkmarks, date from calendar, initials. Signature by drawing, typing or **uploading a photo with background removal** (on the PC, with a threshold slider and ink color). Saved signatures are encrypted for the Windows user. Move, resize, apply to many pages.
- Measure: distance, perimeter, area, scale calibration.

**4. Edit, Protect, Scan, Compare, Check:**
- Edit: add text and images, change or delete a line of existing text, move and replace images, links, header, footer, watermark.
- Protect: **redact (blackout)**, **mask** (color or label), **blur sensitive text**, automatic finding of emails, phone numbers, card, ID and account numbers and dates of birth (on the PC, reviewed before applying), password and permissions, unlock with the known password, remove metadata, certificate signature (`.pfx`/`.p12`) and signature check.
- Scan: OCR to searchable PDF (English bundled), deskew, clean up, scanned images to PDF. Direct scanner hardware is out of scope **(my call)**.
- Compare: two files side by side, text and visual differences, change list.
- Check: find hidden text under boxes, leftover metadata, missing fonts, basic accessibility problems.

**5. AI:** Summarize and Ask, with provider settings and key checks.

## Redaction, mask and blur

All three are permanent once saved. Every affected page is rebuilt as an image with the region filled, so the original characters are gone from the file; OCR then restores selectable text outside the regions. Blur is a blurred *look* painted over a filled region, not a filter on the original, because real blur can be reversed. Related annotations, form values, bookmarks, metadata and earlier saved revisions are stripped. The app re-reads the output and fails the save if any redacted string is still found. The trade-off is a larger file and softer print on affected pages.

## Ask and Summarize (AI)

**Features:** Summarize (whole file, page range or selection; short, detailed or bullet points) and Ask (chat about the open file, with page references).

**Providers.** Chosen in Settings, and switchable from a dropdown in the panel.

| Provider | Note |
|---|---|
| NVIDIA (**default**) | Default model `qwen/qwen4-35b-a3b` |
| Anthropic (Claude) | |
| OpenAI | |
| OpenRouter | |
| Google Gemini | **(my call)** |
| Custom OpenAI-compatible address | Covers local servers such as Ollama, so text can stay on the PC **(my call)** |

Each model dropdown is filled from that provider's model list.

**Keys.** The build includes the owner's NVIDIA key, so AI works by default once the user accepts the notice. Users can add their own key for any provider, including NVIDIA; their key takes priority, and removing it returns to the built-in one. User keys are encrypted for the Windows user, shown masked, removable, and never written to logs. The built-in key is read at build time from `NVIDIA_API_KEY` in `.env`, which git ignores; it is never committed, displayed or logged. A build without it still works and asks for a key.

**Accepted risk of the built-in key.** Anyone with the installer or the installed app can extract it; scrambling it only slows them down. They could then use up its quota or get the account suspended. If that happens, revoke the key and build again. NVIDIA's trial terms also bar making the free access available to others.

**Key validation.** "Test and save" checks the format, then asks the provider:

1. Is the key accepted? (a free account or model-list request; NVIDIA's model list answers without a key, so it does not count there)
2. Can it run a model now? (a one-token test request with the selected model, which may cost a tiny amount)

The result shown is one of: Active, Invalid key, No credit or quota, Rate limited, No access to this model, or Could not reach provider. A key that cannot be checked because of the network may be saved as "Not verified". Status is rechecked on "Test" and updated when a request fails.

**Privacy.** Before sending, detected sensitive items are replaced with placeholders. The toggle is on by default. Detection can miss things, and page images are not masked, so sending a page image needs a separate confirmation. The panel always names the provider that will receive the text. Every other feature works offline.

**NVIDIA terms risk.** The [NVIDIA API Trial Terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf) (version of September 19, 2025) allow free use for testing and evaluation only, not production. They bar uploading personal or confidential data, and let NVIDIA log content and use it to improve its products. Using a free NVIDIA key on real documents, or giving the app to others with it, needs a paid NVIDIA subscription or a different provider. The NVIDIA notice in the app says this. Other providers' own terms and charges apply to their keys.

## Known limits

- PDF to Word keeps text, headings, simple tables and images; complex layouts will differ.
- Editing existing text depends on the font being usable; otherwise a close substitute is used.

## Testing

Unit tests for every PDF operation on sample files, including a test that redacted strings cannot be extracted. A generated sample packet in the spirit of the "sample lease", with our own content. Each stage: build the installer, install on this Windows 11 PC, check screens at several window sizes and scales. Windows 10 needs a test machine or virtual machine; without one it stays untested and the release notes say so.

## Left to the builder

Exact libraries (for example PDF.js for display, pdf-lib or PDFium for changes, qpdf for encryption, Tesseract for OCR), state management, build tooling, icons, exact colors and file layout.
