// The tasks of the rail, in its order. A task is shown once a feature registers it.
import {
  BookOpen,
  CopyCheck,
  FileStack,
  Layers,
  MessageSquareText,
  ListChecks,
  Repeat,
  Ruler,
  ScanLine,
  ShieldCheck,
  Signature,
  TextCursorInput,
  type LucideIcon
} from 'lucide-react'

export const TASKS = [
  { id: 'read', title: 'Read', icon: BookOpen },
  { id: 'comment', title: 'Comment', icon: MessageSquareText },
  { id: 'measure', title: 'Measure', icon: Ruler },
  { id: 'edit', title: 'Edit', icon: TextCursorInput },
  { id: 'pages', title: 'Pages', icon: FileStack },
  { id: 'fill', title: 'Fill & sign', icon: Signature },
  { id: 'protect', title: 'Protect', icon: ShieldCheck },
  { id: 'scan', title: 'Scan', icon: ScanLine },
  { id: 'compare', title: 'Compare', icon: CopyCheck },
  { id: 'convert', title: 'Convert', icon: Repeat },
  { id: 'check', title: 'Check', icon: ListChecks },
  { id: 'batch', title: 'Batch', icon: Layers }
] as const satisfies readonly { id: string; title: string; icon: LucideIcon }[]

export type TaskId = (typeof TASKS)[number]['id']
