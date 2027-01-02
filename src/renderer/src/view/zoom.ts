export const ZOOM_STOPS = [0.1, 0.25, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8]

// The next stop above (1) or below (-1) a zoom.
export function nextZoom(zoom: number, direction: 1 | -1): number {
  return direction > 0
    ? (ZOOM_STOPS.find((stop) => stop > zoom + 0.001) ?? ZOOM_STOPS[ZOOM_STOPS.length - 1])
    : (ZOOM_STOPS.findLast((stop) => stop < zoom - 0.001) ?? ZOOM_STOPS[0])
}

// The most pixels one canvas may take, and the longest a side may be. Past
// what the browser allows, a canvas stays blank.
const MAX_PIXELS = 16 * 1024 * 1024
const MAX_SIDE = 16384

// Canvas pixels per CSS pixel for a page of this size.
export function outputScale(width: number, height: number, ratio: number): number {
  return Math.min(ratio, Math.sqrt(MAX_PIXELS / (width * height)), MAX_SIDE / width, MAX_SIDE / height)
}
