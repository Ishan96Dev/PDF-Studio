// The organize area: the Pages, Convert and Batch tasks, its Home cards, its
// commands and its dialogs.
import type { Session } from '../../doc/session'
import { registerCommand, registerDialog, registerJob, registerTask } from '../registry'
import { showTask } from '../show'
import { ask, type Kind } from './actions'
import { jobs } from './jobs'
import { BatchView } from './ui/BatchView'
import { ConvertView } from './ui/ConvertView'
import { OrganizeDialogs } from './ui/Dialogs'
import { PagesView } from './ui/PagesView'

registerTask({ id: 'pages', View: PagesView })
registerTask({ id: 'convert', View: ConvertView, standalone: true })
registerTask({ id: 'batch', View: BatchView, standalone: true })
jobs.forEach(registerJob)
registerDialog(OrganizeDialogs)

const onDocument = (id: string, title: string, kind: Kind, keywords: string[]): void =>
  registerCommand({
    id,
    title,
    keywords,
    needsDocument: true,
    run: (session: Session | null) => {
      if (session) ask({ kind, sessionId: session.id })
    }
  })

onDocument('organize.crop', 'Crop pages', 'crop', ['trim', 'margins'])
onDocument('organize.resize', 'Resize pages', 'resize', ['paper', 'a4', 'letter'])
onDocument('organize.watermark', 'Add a watermark', 'watermark', ['stamp'])
onDocument('organize.numbers', 'Add page numbers', 'numbers', ['footer', 'header'])
onDocument('organize.password', 'Set or remove the password', 'password', ['protect', 'encrypt', 'lock'])
onDocument('organize.grayscale', 'Make grayscale', 'grayscale', ['black and white', 'colour'])
onDocument('organize.toImages', 'PDF to pictures', 'images', ['png', 'jpeg', 'export'])
onDocument('organize.toText', 'PDF to text', 'text', ['txt', 'export'])
onDocument('organize.extractImages', 'Extract pictures', 'pictures', ['images'])
registerCommand({ id: 'organize.batch', title: 'Batch: many files at once', keywords: ['bulk'], run: () => showTask('batch') })
