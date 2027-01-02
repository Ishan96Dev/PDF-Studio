// Where feature areas add what they do. Registered as a module loads, before the
// app is drawn; nothing is ever taken away.
import type { LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import type { OpenedFile } from '../../../shared/api'
import type { Session } from '../doc/session'
import type { TaskId } from './tasks'
import type { PageOverlayProps } from './overlay'

export type TaskDef = {
  id: Exclude<TaskId, 'read'>
  // Replaces the Read toolbar above the pages (or sits above View).
  Toolbar?: ComponentType<{ session: Session }>
  // The right panel while this task is chosen.
  Panel?: ComponentType<{ session: Session }>
  // Replaces the pages. With `standalone`, it also works with no document open,
  // and `session` may then be null.
  View?: ComponentType<{ session: Session | null }>
  standalone?: boolean
  // Drawn over every page while this task is chosen. Nothing in it takes the
  // mouse unless it says `pointer-events: auto`.
  Overlay?: ComponentType<PageOverlayProps>
}

export type JobDef = {
  id: string
  title: string
  blurb: string
  icon: LucideIcon
  // What its card takes, by click or drop: one PDF, several PDFs, or pictures.
  accepts: 'one' | 'many' | 'images'
  run(files: OpenedFile[]): void | Promise<void>
}

export type CommandDef = {
  id: string
  title: string
  keywords?: string[]
  // Listed only while a document is in front.
  needsDocument?: boolean
  run(session: Session | null): void
}

export type AskDef = { Panel: ComponentType<{ session: Session }> }

export const registry = {
  tasks: new Map<TaskId, TaskDef>(),
  jobs: [] as JobDef[],
  commands: [] as CommandDef[],
  dialogs: [] as ComponentType[],
  ask: null as AskDef | null
}

export function registerTask(task: TaskDef): void {
  if (registry.tasks.has(task.id)) throw new Error(`The task ${task.id} is registered twice`)
  registry.tasks.set(task.id, task)
}

export function registerJob(job: JobDef): void {
  registry.jobs.push(job)
}

export function registerCommand(command: CommandDef): void {
  registry.commands.push(command)
}

// A component mounted once for the life of the app, for an area's own dialogs.
export function registerDialog(dialog: ComponentType): void {
  registry.dialogs.push(dialog)
}

// The Ask button in the title bar, and the panel it opens.
export function registerAsk(ask: AskDef): void {
  registry.ask = ask
}
