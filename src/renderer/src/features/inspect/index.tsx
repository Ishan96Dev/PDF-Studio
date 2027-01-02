// The inspect area: the Scan, Compare and Check tasks.
import { FileSearch, GitCompare, Images, ScanText } from 'lucide-react'
import { useSessions } from '../../doc/session'
import { registerJob, registerTask } from '../registry'
import { openAll, openInTask, showTask } from '../show'
import { CheckOverlay, CheckPanel } from './CheckPanel'
import { CompareView } from './CompareView'
import { ScanView } from './ScanView'
import { addPictures, useCompare, useScan } from './store'

registerTask({ id: 'scan', View: ScanView, standalone: true })
registerTask({ id: 'compare', View: CompareView, standalone: true })
registerTask({ id: 'check', Panel: CheckPanel, Overlay: CheckOverlay })

registerJob({
  id: 'inspect.ocr',
  title: 'Recognise text (OCR)',
  blurb: 'Make a scanned PDF searchable',
  icon: ScanText,
  accepts: 'one',
  run: async (files) => {
    useScan.setState({ tab: 'read' })
    await openInTask(files, 'scan')
  }
})

registerJob({
  id: 'inspect.pictures',
  title: 'Scans to PDF',
  blurb: 'Straighten and combine pictures of pages',
  icon: Images,
  accepts: 'images',
  run: (files) => {
    addPictures(files)
    showTask('scan')
  }
})

registerJob({
  id: 'inspect.compare',
  title: 'Compare files',
  blurb: 'Find what changed between two PDFs',
  icon: GitCompare,
  accepts: 'many',
  run: async (files) => {
    await openAll(files.slice(0, 2))
    const opened = files.map(
      (file) => useSessions.getState().sessions.find((s) => s.path.toLowerCase() === file.path.toLowerCase())?.id ?? ''
    )
    useCompare.setState({ leftId: opened[0], rightId: opened[1] ?? '', key: '' })
    showTask('compare')
  }
})

registerJob({
  id: 'inspect.check',
  title: 'Check a PDF',
  blurb: 'Hidden text, metadata, fonts, accessibility',
  icon: FileSearch,
  accepts: 'one',
  run: (files) => openInTask(files, 'check')
})
