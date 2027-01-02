// Every conversion, as cards.
import {
  Contrast,
  FileImage,
  FileText,
  FileType2,
  FolderOpen,
  Images,
  Minimize2,
  PictureInPicture2,
  type LucideIcon
} from 'lucide-react'
import { openFiles } from '../../../app/commands'
import { runJobCard } from '../../../app/jobs'
import type { Session } from '../../../doc/session'
import { Button, toast } from '../../../ui'
import { ask, type Kind } from '../actions'
import styles from './organize.module.css'
import { picturesJob } from '../jobs'

const TOOLS: { kind: Kind; title: string; about: string; icon: LucideIcon }[] = [
  { kind: 'word', title: 'PDF to Word', about: 'An editable .docx file', icon: FileType2 },
  { kind: 'images', title: 'PDF to pictures', about: 'Each page as PNG or JPEG', icon: FileImage },
  { kind: 'text', title: 'PDF to text', about: 'The words in a .txt file', icon: FileText },
  { kind: 'pictures', title: 'Extract pictures', about: 'Save the pictures inside the file', icon: Images },
  { kind: 'compress', title: 'Compress', about: 'Make the file smaller', icon: Minimize2 },
  { kind: 'grayscale', title: 'Grayscale', about: 'Remove all colour', icon: Contrast }
]

export function ConvertView({ session }: { session: Session | null }) {
  return (
    <div className={styles.page}>
      <div className={styles.column}>
        <h2 className={styles.heading}>Make a PDF</h2>
        <ul className={styles.cards} aria-label="Make a PDF">
          <li>
            <button
              type="button"
              className={styles.card}
              onClick={() => void runJobCard(picturesJob).catch((e) => toast(e.message, 'error'))}
            >
              <PictureInPicture2 aria-hidden="true" />
              <strong>Pictures to PDF</strong>
              <span>JPEG, PNG and WebP, one page each</span>
            </button>
          </li>
        </ul>
        <h2 className={styles.heading}>{session ? `Convert ${session.name}` : 'Convert a PDF'}</h2>
        {!session && (
          <div className={styles.row}>
            <p className={styles.muted}>Open a PDF to use these.</p>
            <Button label="Open PDF" icon={<FolderOpen />} onClick={openFiles} />
          </div>
        )}
        <ul className={styles.cards} aria-label="Convert a PDF">
          {TOOLS.map(({ kind, title, about, icon: Icon }) => (
            <li key={kind}>
              <button
                type="button"
                className={styles.card}
                disabled={!session}
                onClick={() => ask({ kind, sessionId: session!.id })}
              >
                <Icon aria-hidden="true" />
                <strong>{title}</strong>
                <span>{about}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
