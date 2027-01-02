// The same work on many files, one at a time. A file that fails is reported and
// the rest are still done.
export type Status = 'waiting' | 'working' | 'done' | 'failed' | 'skipped'
export type ItemResult = { name: string; status: Status; message?: string; outputs?: string[] }
export type Output = { name: string; data: Uint8Array }

export async function runBatch<File extends { name: string }>(
  files: File[],
  action: (file: File, signal?: AbortSignal) => Promise<Output[]>,
  write: (name: string, data: Uint8Array) => Promise<string>,
  onItem: (index: number, result: ItemResult) => void,
  signal?: AbortSignal
): Promise<ItemResult[]> {
  const results: ItemResult[] = []
  for (const [i, file] of files.entries()) {
    const set = (result: Omit<ItemResult, 'name'>): void => {
      results[i] = { name: file.name, ...result }
      onItem(i, results[i])
    }
    if (signal?.aborted) {
      set({ status: 'skipped' })
      continue
    }
    set({ status: 'working' })
    try {
      const made = await action(file, signal)
      signal?.throwIfAborted()
      const outputs: string[] = []
      for (const { name, data } of made) {
        signal?.throwIfAborted()
        outputs.push(await write(name, data))
      }
      set({ status: 'done', outputs })
    } catch (error) {
      if (signal?.aborted) set({ status: 'skipped' })
      else set({ status: 'failed', message: error instanceof Error ? error.message : 'That did not work.' })
    }
  }
  return results
}
