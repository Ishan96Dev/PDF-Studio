// The largest attachment handed to the main process to be saved.
export const MAX_SAVE_BYTES = 512 * 1024 * 1024
// One print job. The pages are held together, as pictures, on their way to be
// printed, so both their number and their size are bounded.
export const MAX_PRINT_PAGES = 1000
export const MAX_PRINT_PAGE_BYTES = 64 * 1024 * 1024
export const MAX_PRINT_BYTES = 512 * 1024 * 1024
