// The Home cards.
import { Combine, FileImage, FileType2, Minimize2, Scissors } from 'lucide-react'
import type { OpenedFile } from '../../../../shared/api'
import { useSessions } from '../../doc/session'
import type { JobDef } from '../registry'
import { openInTask } from '../show'
import type { TaskId } from '../tasks'
import { ask, type Kind } from './actions'

// Opens the file in a task, and its dialog once it is open.
const openThen =
  (task: TaskId, kind: Kind) =>
  async (files: OpenedFile[]): Promise<void> => {
    await openInTask(files, task)
    const { sessions, activeId } = useSessions.getState()
    const session = sessions.find((s) => s.id === activeId)
    // Not if the file could not be opened.
    if (session && session.path.toLowerCase() === files[0].path.toLowerCase()) ask({ kind, sessionId: session.id })
  }

export const picturesJob: JobDef = {
  id: 'organize.pictures',
  title: 'Images to PDF',
  blurb: 'Turn pictures into one PDF',
  icon: FileImage,
  accepts: 'images',
  run: (files) => ask({ kind: 'fromPictures', files })
}

export const jobs: JobDef[] = [
  {
    id: 'organize.merge',
    title: 'Merge',
    blurb: 'Join several PDFs into one',
    icon: Combine,
    accepts: 'many',
    run: (files) => ask({ kind: 'merge', files })
  },
  { id: 'organize.split', title: 'Split', blurb: 'Cut a PDF into parts', icon: Scissors, accepts: 'one', run: openThen('pages', 'split') },
  { id: 'organize.compress', title: 'Compress', blurb: 'Make a PDF smaller', icon: Minimize2, accepts: 'one', run: openThen('convert', 'compress') },
  { id: 'organize.word', title: 'PDF to Word', blurb: 'Get an editable document', icon: FileType2, accepts: 'one', run: openThen('convert', 'word') },
  picturesJob
]
