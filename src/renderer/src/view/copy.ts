// Copying page text. Only the pages near the view are in the document, so a copy
// that spans pages is put together from the text of each page instead.

// A place in a page's text: how many characters that are not blanks come before.
export type End = { page: number; chars: number }

// The index in `text` just after that many characters that are not blanks.
function cutAt(text: string, chars: number): number {
  let seen = 0
  let at = 0
  while (at < text.length && seen < chars) if (!/\s/.test(text[at++])) seen++
  return at
}

// The text from one place to another, where `pages` holds each page's text.
export function selectedText(pages: string[], from: End, to: End): string {
  const parts = pages.slice(from.page - 1, to.page)
  if (!parts.length) return ''
  const last = parts.length - 1
  parts[last] = parts[last].slice(0, cutAt(parts[last], to.chars))
  parts[0] = parts[0].slice(cutAt(parts[0], from.chars)).trimStart()
  return parts.join('\n')
}

const pageAround = (node: Node | null): HTMLElement | null =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-page]') ?? null

export const pageOfNode = (node: Node | null): number | undefined => {
  const page = pageAround(node)
  return page ? Number(page.dataset.page) : undefined
}

// Where an end of the selection is, if it is in or beside a page.
export function endOf(node: Node, offset: number, isEnd: boolean): End | undefined {
  const page = pageAround(node)
  if (!page) {
    // Between pages: the whole of the one beside it, or none of it.
    const beside = node.childNodes[isEnd ? offset - 1 : offset]
    return beside instanceof HTMLElement && beside.dataset.page
      ? { page: Number(beside.dataset.page), chars: isEnd ? Infinity : 0 }
      : undefined
  }
  const content = page.querySelector('.textLayer') ?? page
  if (!content.contains(node)) return undefined
  const range = document.createRange()
  range.selectNodeContents(content)
  // The reader's own heading for the page is not part of its text.
  const label = content.querySelector('[data-page-label]')
  if (label) range.setStartAfter(label)
  range.setEnd(node, offset)
  return { page: Number(page.dataset.page), chars: range.toString().replace(/\s/g, '').length }
}
