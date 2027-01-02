// The largest attachment handed to the main process to be saved.
export const MAX_SAVE_BYTES = 512 * 1024 * 1024
// One print job. Its pages go to disk one at a time; these bound the disk and
// what the window that prints them has to load.
export const MAX_PRINT_PAGES = 1000
export const MAX_PRINT_PAGE_BYTES = 64 * 1024 * 1024
export const MAX_PRINT_BYTES = 2 * 1024 * 1024 * 1024
// The largest file opened, and so the largest written.
export const MAX_DOCUMENT_BYTES = 1024 ** 3
// The most text put on the clipboard in one go, in characters.
export const MAX_CLIPBOARD_TEXT = 20 * 1024 * 1024
