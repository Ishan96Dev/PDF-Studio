// The largest attachment handed to the main process to be saved.
export const MAX_SAVE_BYTES = 512 * 1024 * 1024
// One print job. Its pages go to disk one at a time; these bound the disk and
// what the window that prints them has to load.
export const MAX_PRINT_PAGES = 1000
export const MAX_PRINT_PAGE_BYTES = 64 * 1024 * 1024
export const MAX_PRINT_BYTES = 2 * 1024 * 1024 * 1024
