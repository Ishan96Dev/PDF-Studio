// Reads tokens.css as data, for places CSS variables cannot reach.

export function themeTokens(
  css: string,
  theme: 'light' | 'dark',
  accent: string
): Record<string, string> {
  // At-rule blocks are overrides for special conditions, not the theme itself.
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  const blocks = new Map<string, Record<string, string>>()
  for (const [, selector, body] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars: Record<string, string> = {}
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[name] = value.trim()
    blocks.set(selector.trim(), vars)
  }

  const dark = theme === 'dark' ? ":root[data-theme='dark']" : null
  const selectors = [':root', dark, `:root[data-accent='${accent}']`, dark && `${dark}[data-accent='${accent}']`]
  return Object.assign({}, ...selectors.map((selector) => selector && blocks.get(selector)))
}
