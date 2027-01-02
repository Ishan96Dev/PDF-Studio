// A job from its card, the command palette or a drop.
import type { OpenedFile } from '../../../shared/api'
import type { JobDef } from '../features/registry'

// Asks for the files the job takes, then runs it. Nothing if none were chosen.
export async function runJobCard(job: JobDef, dropped?: File[]): Promise<void> {
  let files: OpenedFile[]
  // One PDF is opened as any document is, and so is listed as recent.
  if (job.accepts === 'one') {
    files = (await (dropped ? window.studio.openDropped(dropped) : window.studio.openDialog())).slice(0, 1)
  } else {
    const kind = job.accepts === 'images' ? 'images' : 'pdf'
    files = await (dropped ? window.studio.pickDropped(dropped, kind) : window.studio.pickFiles(kind, true))
  }
  if (!files.length) return
  await job.run(files)
}
