// Nothing with unsaved changes closes without a yes.
import { save } from '../doc/edit'
import { useSessions, type Session } from '../doc/session'
import { toast } from '../ui/Toast'
import { confirm } from './confirm'

// True if the document may now be closed.
async function settle(session: Session): Promise<boolean> {
  useSessions.setState({ activeId: session.id })
  const choice = await confirm({
    title: 'Save changes?',
    message: `${session.name} has changes that are not saved.`,
    actions: [
      { id: 'discard', label: "Don't save" },
      { id: 'cancel', label: 'Cancel' },
      { id: 'save', label: 'Save', primary: true }
    ]
  })
  if (choice === 'discard') return true
  if (choice !== 'save') return false
  try {
    return await save(session.id)
  } catch (error) {
    console.error(error)
    toast((error as Error).message, 'error')
    return false
  }
}

// One question about a document, however often it is asked to close.
const asking = new Set<string>()

export async function requestClose(id: string): Promise<void> {
  const session = useSessions.getState().sessions.find((s) => s.id === id)
  if (!session) return
  if (!session.dirty) return useSessions.getState().close(id)
  if (asking.has(id)) return
  asking.add(id)
  try {
    if (await settle(session)) useSessions.getState().close(id)
  } finally {
    asking.delete(id)
  }
}

let closingWindow = false

export async function requestWindowClose(): Promise<void> {
  if (closingWindow) return
  closingWindow = true
  try {
    for (const session of useSessions.getState().sessions) {
      const now = useSessions.getState().sessions.find((s) => s.id === session.id)
      if (now?.dirty && !(await settle(now))) return
    }
    await window.studio.closeWindow()
  } finally {
    closingWindow = false
  }
}
