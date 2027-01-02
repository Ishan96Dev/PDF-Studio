// A pattern can take for ever on the wrong text, so it runs here, where it can
// be stopped without stopping the window.
import { findMatches, type SearchOptions } from './search'

self.onmessage = ({ data }: MessageEvent<{ pages: string[]; query: string; options: SearchOptions }>) => {
  self.postMessage(findMatches(data.pages, data.query, data.options))
}
