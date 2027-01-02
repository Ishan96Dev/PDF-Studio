import type { Appearance } from '../../../shared/api'

export function applyAppearance(a: Appearance, systemDark: boolean): void {
  const dataset = document.documentElement.dataset
  dataset.theme = a.mode === 'system' ? (systemDark ? 'dark' : 'light') : a.mode
  dataset.accent = a.accent
  dataset.density = a.density
  dataset.bg = a.background
}

// WCAG 2 contrast ratio of two #RRGGBB colours, from 1 to 21.
export function contrast(hexA: string, hexB: string): number {
  const [low, high] = [luminance(hexA), luminance(hexB)].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05)
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// Applies the saved appearance and keeps it in step with the system theme.
export async function initTheme(): Promise<void> {
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const refresh = async (): Promise<void> =>
    applyAppearance(await window.studio.getAppearance(), system.matches)
  system.addEventListener('change', () => void refresh())
  await refresh()
}
