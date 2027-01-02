// Nothing with unsaved changes closes without a yes.
import { outputChecks, pending } from '../doc/checks'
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
    // Already asked about, if there was anything to ask.
    return await save(session.id, { marks: false })
  } catch (error) {
    console.error(error)
    toast((error as Error).message, 'error')
    return false
  }
}

// True if the document with this id may now be closed.
async function mayClose(id: string): Promise<boolean> {
  const find = (): Session | undefined => useSessions.getState().sessions.find((s) => s.id === id)
  const asks = outputChecks.flatMap((check) => check(id) ?? [])
  if (asks.length) useSessions.setState({ activeId: id })
  for (const ask of asks) if (!(await ask())) return false
  const now = find()
  return !now?.dirty || settle(now)
}

// One question about a document, however often it is asked to close.
const asking = new Set<string>()

export async function requestClose(id: string): Promise<void> {
  const session = useSessions.getState().sessions.find((s) => s.id === id)
  if (!session) return
  if (!session.dirty && !pending(id)) return useSessions.getState().close(id)
  if (asking.has(id)) return
  asking.add(id)
  try {
    if (await mayClose(id)) useSessions.getState().close(id)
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
      if (!(await mayClose(session.id))) return
    }
    await window.studio.closeWindow()
  } finally {
    closingWindow = false
  }
}
