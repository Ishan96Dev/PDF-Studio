# PDF-Studio
An all-in-one Windows PDF productivity toolkit. Read, comment, edit, organize, convert, sign, protect, scan, compare and check PDF files in one desktop app. Everything except Ask and Summarize works offline, and your files stay on the computer.

## Features

| Task | What it does |
|---|---|
| Read | Tabs, zoom, rotate, page layouts, night mode, rulers, find, word count, properties, bookmarks, layers, attachments, printing |
| Comment | Highlight, underline, strikethrough, note, text box, pen, shapes, lines and arrows, stamps with a date, replies, delete |
| Measure | Distance, perimeter and area, with a scale you can calibrate |
| Edit | Add text and pictures, change or delete a line of text, move and replace pictures, links, header, footer and watermark |
| Pages | Reorder, rotate, delete, extract, insert, duplicate, crop, resize, split, merge, watermark, page numbers, password |
| Fill & sign | Form fields, finding fields on flat forms, text, ticks, dates, initials, signatures drawn, typed or taken from a photo with the background removed |
| Protect | Redact, mask or blur, find private details, password and permissions, remove a password you know, remove metadata, sign with a certificate, check signatures |
| Scan | OCR to a searchable PDF (English), straighten and clean pages, pictures to PDF |
| Compare | Two versions side by side, with text and picture differences |
| Convert | PDF to Word, pictures and text, extract pictures, compress, grayscale, pictures to PDF |
| Check | Text hidden under boxes, leftover information, missing fonts, basic accessibility |
| Batch | Compress, convert, watermark, page numbers or password on many files |
| Ask | Summarize a file, pages or a selection, and ask questions about it |

Home has a card for each common job, and "Try with a sample" opens an invented tenancy packet to try the tools on. Ctrl+K lists every command. Undo, redo, Save and Save as work with every editing tool.

## Redaction

Redact, mask and blur remove what is under the box; they do not just cover it. Each marked page is rebuilt as a picture, so nothing underneath can be recovered from the saved file. See the limits below for what else is removed.

## Ask and Summarize

These send text from your document to the AI provider named in the panel: NVIDIA (default), Anthropic, OpenAI, OpenRouter, Google Gemini, or your own OpenAI-compatible address such as a local server. You are told before the first send.

- "Hide sensitive items" replaces detected emails, phone numbers, card, ID and account numbers and dates of birth before sending. It can miss things, and page images are not masked.
- Your own keys are encrypted for your Windows user. A build can also carry an NVIDIA key, which anyone with the installer can extract.
- NVIDIA's API trial terms allow testing and evaluation only and bar uploading personal or confidential data. Using it on real documents needs a paid subscription or another provider.

## Install

Run `PDF-Studio-Setup-0.2.0.exe`. It installs for the current user by default and needs no administrator rights. The installer is not code signed, so Windows SmartScreen may warn before it starts.

PDF Studio is added to "Open with" for `.pdf` files. It does not make itself the default; you can choose that in Windows Settings under Default apps. Uninstalling keeps your settings, recent files list, saved signatures and AI keys in `%APPDATA%\PDF Studio`.

## Supported systems

Windows 10 (1809 or later) and Windows 11, 64-bit. It has been tried on Windows 11 only. **Windows 10 is untested.**

## Known limits

Pages and converting

- Extract, split and merge drop bookmarks, and links that led to pages left behind. Form fields are kept; in a merged file a clashing field name gets a number. Form scripts that calculate fields are not carried over.
- A merged file takes the first protected input's password to open.
- Deleting pages also removes links and bookmarks that pointed at them, and article threads.
- Watermark text and page numbers are limited to Latin characters.
- Compress leaves CMYK, indexed, 1-bit and colour-keyed pictures as they are.
- PDF to Word keeps text, headings, simple tables and pictures. Complex layouts will differ.

Editing, filling and measuring

- Editing a signed file breaks its signature. The app asks first, and Save then offers a new file.
- An owner password cannot be recovered from a file. If you opened it without that password, the first edit asks, and the old owner password stops working in the edited copy. Opened with the owner password of an AES-256 file, the separate password to open cannot be recovered either.
- Change a line works on level text drawn directly on the page. The replacement uses Helvetica, Times or Courier, Latin characters only, and text does not reflow.
- Move and replace work on pictures drawn directly on the page.
- Form fields accept Latin text only. Finding fields on a flat form is a guess that you review.
- A measurement scale is not saved in the file, and measurements cannot be resized.
- Typed signature styles use Windows fonts.

Protect

- A redacted page becomes a picture. Redaction also removes bookmarks, links, forms, comments, attachments, layers and metadata. Undo holds the unredacted version until the file is closed.
- Marks that are not applied hide nothing. Save, print, export and close ask whether to apply them.
- Finding private details is pattern based and English. It finds no names or postal addresses.
- Certificate signing needs an RSA key and a file without a password, and rewrites the file, so earlier signatures stop being valid. The signature check does not check the trust chain or revocation.

Scan, compare and check

- OCR is English only.
- Straighten and clean replaces the page with a picture, so its links, comments and form fields go.
- Compare is slow on very long files.
- Finding hidden text is an estimate and can miss or over-report.

AI

- The providers' real services have not been tried; the app was tested against a local stand-in.

## Build from source

Needs Node.js 22.13 or later. To build in an NVIDIA key, put `NVIDIA_API_KEY=...` in `.env`, which git ignores. Without it the app asks for a key.

```powershell
npm install
npm run dev        # run with hot reload
npm run typecheck
npm test           # unit tests
npm run e2e        # builds, then drives the app
npm run dist       # builds release/PDF-Studio-Setup-<version>.exe
```

Third-party licenses are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
