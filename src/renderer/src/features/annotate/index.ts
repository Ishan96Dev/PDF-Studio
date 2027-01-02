// The annotate area: the Comment, Fill & sign and Measure tasks.
import { Signature } from 'lucide-react'
import { useSessions } from '../../doc/session'
import { registerCommand, registerDialog, registerJob, registerTask } from '../registry'
import { openInTask, showTask } from '../show'
import { CommentPanel, CommentToolbar } from './CommentUi'
import { chooseFillTool, FillPanel, FillToolbar } from './FillUi'
import { MeasurePanel, MeasureToolbar } from './MeasureUi'
import { CommentOverlay, FillOverlay, MeasureOverlay } from './overlays'
import { SignatureDialog } from './SignatureDialog'

registerTask({ id: 'comment', Toolbar: CommentToolbar, Panel: CommentPanel, Overlay: CommentOverlay })
registerTask({ id: 'fill', Toolbar: FillToolbar, Panel: FillPanel, Overlay: FillOverlay })
registerTask({ id: 'measure', Toolbar: MeasureToolbar, Panel: MeasurePanel, Overlay: MeasureOverlay })

registerDialog(SignatureDialog)

registerJob({
  id: 'sign',
  title: 'Sign',
  blurb: 'Fill in a form and add your signature',
  icon: Signature,
  accepts: 'one',
  run: async (files) => {
    await openInTask(files, 'fill')
    // Not if the file could not be opened.
    if (useSessions.getState().activeId) chooseFillTool('sign')
  }
})

registerCommand({
  id: 'annotate.sign',
  title: 'Add signature',
  keywords: ['sign', 'initials'],
  needsDocument: true,
  run: () => {
    showTask('fill')
    chooseFillTool('sign')
  }
})
