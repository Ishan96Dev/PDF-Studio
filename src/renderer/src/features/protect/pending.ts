// Redaction, mask and blur marks that have not been applied: the file going out
// would still show what is under them.
import { runBusy } from '../../app/busy'
import { confirm } from '../../app/confirm'
import { outputChecks } from '../../doc/checks'
import { settled } from '../../doc/edit'
import { useSessions, type Session } from '../../doc/session'
import { applyMarks } from './apply'
import { keyOf, useProtect } from './store'

const find = (id: string): Session | undefined => useSessions.getState().sessions.find((s) => s.id === id)

outputChecks.push((id) => {
  const { key, marks, others } = useProtect.getState()
  const session = find(id)
  if (!session || !marks.length || !key.startsWith(`${id}:`)) return null
  // Places marked before the document changed may no longer be the right ones.
  const isStale = (): boolean => key !== keyOf(find(id) ?? session)
  const ask = async (): Promise<boolean> => {
    const stale = isStale()
    const choice = await confirm({
      title: 'Marks are not applied',
      message: stale
        ? `${session.name} has marks made before its latest change. They can no longer be applied, and what is under them is still in the file.`
        : `${session.name} has marks that are not applied, so what is under them is still in the file. Applying rebuilds the marked pages as pictures and removes bookmarks, links, form fields, comments, attachments and metadata.`,
      actions: [
        { id: 'cancel', label: 'Cancel' },
        { id: 'without', label: 'Save without them' },
        ...(stale ? [] : [{ id: 'apply', label: 'Apply', primary: true }])
      ]
    })
    if (choice === 'without') return true
    if (choice !== 'apply') return false
    // The pages may have changed while the question was open: then ask again.
    await settled(id)
    if (isStale()) return ask()
    const done = await runBusy('Removing the marked content', async (signal, progress) => {
      await applyMarks(find(id)!, marks, others, { signal, progress })
      return true
    })
    if (done) useProtect.setState({ marks: [] })
    return done === true
  }
  return ask
})
