# PDF-Studio
An all-in-one Windows PDF productivity toolkit designed to simplify document management. Merge, split, compress, convert, edit, sign, protect, and organize PDF files through a modern, intuitive desktop interface. Supports offline processing, batch operations, and privacy-focused local file management.

The list above is the goal. Version 0.1.0 (stage 1) reads PDF files: tabs, zoom and rotation, side panels, find, word count, document properties and printing.

## Install

Run `PDF-Studio-Setup-0.1.0.exe`. It installs for the current user by default and needs no administrator rights. The installer is not code signed, so Windows SmartScreen may warn before it starts.

PDF Studio is added to "Open with" for `.pdf` files. It does not make itself the default; you can choose that in Windows Settings under Default apps. Uninstalling keeps your recent files list and settings in `%APPDATA%\PDF Studio`.

## Supported systems

Windows 10 (1809 or later) and Windows 11, 64-bit. It has been tried on Windows 11 only. **Windows 10 is untested.**

## Build from source

Needs Node.js 22.13 or later.

```powershell
npm install
npm run dev        # run with hot reload
npm run typecheck
npm test           # unit tests
npm run e2e        # builds, then drives the app
npm run dist       # builds release/PDF-Studio-Setup-<version>.exe
```

Third-party licenses are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
