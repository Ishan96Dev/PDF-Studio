// Moving between tasks, and opening files into them.
import type { OpenedFile } from '../../../shared/api'
import { useSessions } from '../doc/session'
import { usePanelChoice } from '../panels/choice'
import { toast } from '../ui/Toast'
import { registry } from './registry'
import type { TaskId } from './tasks'

export function showTask(task: TaskId): void {
  const { activeId, update } = useSessions.getState()
  useSessions.setState({ task })
  // Reader view has no pages for a task to work on.
  if (task !== 'read' && activeId) update(activeId, { reader: false })
  const panel = !!registry.tasks.get(task)?.Panel
  usePanelChoice.setState({
    tab: panel ? 'task' : 'properties',
    // The panel opens with the task, or follows the window again.
    options: panel ? true : undefined,
    openedByFind: false
  })
}

// One after another, so tabs appear in the order the files were given.
export async function openAll(files: OpenedFile[]): Promise<void> {
  for (const file of files) {
    await useSessions
      .getState()
      .open(file)
      .catch((error) => {
        console.error(error)
        toast(error instanceof Error ? error.message : 'That did not work.', 'error')
      })
  }
}

// For a job that works on an open document.
export async function openInTask(files: OpenedFile[], task: TaskId): Promise<void> {
  await openAll(files)
  showTask(task)
}
