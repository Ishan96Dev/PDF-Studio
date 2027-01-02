// The protect area: the Protect and Edit tasks, their jobs and commands.
import { Eraser, EyeOff, FileKey, KeyRound, LockOpen, PencilLine } from 'lucide-react'
import { registerCommand, registerDialog, registerJob, registerTask } from '../registry'
import { openInTask, showTask } from '../show'
import { ProtectDialogs } from './Dialogs'
import { EditOverlay, EditPanel, EditToolbar } from './EditUI'
import { ProtectOverlay, ProtectPanel, ProtectToolbar } from './ProtectUI'
import { useDialog, type SecurityDialog } from './store'
import './pending'

registerTask({ id: 'protect', Toolbar: ProtectToolbar, Panel: ProtectPanel, Overlay: ProtectOverlay })
registerTask({ id: 'edit', Toolbar: EditToolbar, Panel: EditPanel, Overlay: EditOverlay })
registerDialog(ProtectDialogs)

type Tool = {
  id: string
  title: string
  blurb: string
  icon: typeof EyeOff
  task: 'protect' | 'edit'
  dialog?: SecurityDialog
  keywords: string[]
}

const TOOLS: Tool[] = [
  { id: 'redact', title: 'Redact and mask', blurb: 'Permanently black out, mask or blur private content', icon: EyeOff, task: 'protect', keywords: ['redact', 'blackout', 'blur', 'mask', 'private'] },
  { id: 'password', title: 'Protect with password', blurb: 'Set a password and what is allowed', icon: KeyRound, task: 'protect', dialog: 'password', keywords: ['encrypt', 'permissions', 'lock'] },
  { id: 'unlock', title: 'Remove password', blurb: 'Unlock a PDF whose password you know', icon: LockOpen, task: 'protect', dialog: 'unlock', keywords: ['unlock', 'decrypt'] },
  { id: 'metadata', title: 'Remove metadata', blurb: 'Strip author, dates and hidden details', icon: Eraser, task: 'protect', dialog: 'metadata', keywords: ['sanitise', 'author', 'properties'] },
  { id: 'certificate', title: 'Certificate signature', blurb: 'Sign with a .pfx or .p12 file', icon: FileKey, task: 'protect', dialog: 'sign', keywords: ['digital signature', 'pfx', 'p12'] },
  { id: 'edit', title: 'Edit PDF', blurb: 'Change text and pictures, add links and watermarks', icon: PencilLine, task: 'edit', keywords: ['text', 'image', 'link'] }
]

for (const { id, title, blurb, icon, task, dialog, keywords } of TOOLS) {
  registerJob({
    id: `protect.${id}`,
    title,
    blurb,
    icon,
    accepts: 'one',
    run: async (files) => {
      await openInTask(files, task)
      if (dialog) useDialog.setState({ open: dialog })
    }
  })
  registerCommand({
    id: `protect.${id}`,
    title,
    keywords,
    needsDocument: true,
    run: () => {
      showTask(task)
      if (dialog) useDialog.setState({ open: dialog })
    }
  })
}

const more: [id: string, title: string, task: 'protect' | 'edit', dialog: SecurityDialog, keywords: string[]][] = [
  ['protect.signatures', 'Check signatures', 'protect', 'signatures', ['certificate', 'verify']],
  ['protect.watermark', 'Add watermark, header or footer', 'edit', 'stamp', ['page numbers', 'stamp']]
]
for (const [id, title, task, dialog, keywords] of more) {
  registerCommand({
    id,
    title,
    keywords,
    needsDocument: true,
    run: () => {
      showTask(task)
      useDialog.setState({ open: dialog })
    }
  })
}
