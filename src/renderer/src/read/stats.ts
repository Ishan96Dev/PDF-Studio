// A word is a run of characters with a letter or a number in it.
export const countWords = (pages: string[]): number =>
  pages.reduce((sum, page) => sum + (page.match(/\S+/g)?.filter((run) => /[\p{L}\p{N}]/u.test(run)).length ?? 0), 0)
