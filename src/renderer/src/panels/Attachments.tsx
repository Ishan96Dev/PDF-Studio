import { Download } from 'lucide-react'
import { useState } from 'react'
import { MAX_SAVE_BYTES } from '../../../shared/limits'
import type { Session } from '../doc/session'
import { IconButton, toast } from '../ui'
import { Note, readable, useFromDocument } from './common'
import styles from './SidePanel.module.css'

const MOST = 500

type File = { filename: string; rawFilename?: string; description?: string }

export function Attachments({ session }: { session: Session }) {
  const { doc } = session
  const { data, failed } = useFromDocument(() => doc.getAttachments())
  const [saving, setSaving] = useState<string | null>(null)

  if (failed) return <Note>The attachments couldn&apos;t be read.</Note>
  if (data === undefined) return <Note>Reading attachments…</Note>
  const files = [...((data ?? []) as Iterable<[string, File]>)].slice(0, MOST)
  if (!files.length) return <Note>This file has no attachments.</Note>

  // Saved where the user says, and that is all: never opened or run from here.
  const save = async (key: string, file: File): Promise<void> => {
    setSaving(key)
    try {
      const content: unknown = await doc.getAttachmentContent(key)
      if (!(content instanceof Uint8Array)) return toast("That attachment couldn't be read.", 'error')
      if (content.byteLength > MAX_SAVE_BYTES) return toast('That attachment is too large to save.', 'error')
      // A copy, so that only these bytes are sent.
      const path = await window.studio.saveAs(file.filename, new Uint8Array(content))
      if (path) toast(`Saved ${path.slice(path.lastIndexOf('\\') + 1)}`, 'success')
    } catch (error) {
      console.error(error)
      toast("The attachment couldn't be saved.", 'error')
    } finally {
      setSaving(null)
    }
  }

  return (
    <ul className={styles.list} aria-label="Attachments">
      {files.map(([key, file]) => {
        const name = readable(file.filename, 'attachment')
        return (
          <li key={key} className={styles.file}>
            <div>
              {name}
              {file.description && <span className={styles.about}>{readable(file.description, '')}</span>}
            </div>
            <IconButton
              label={`Save ${name}`}
              icon={<Download />}
              disabled={saving !== null}
              onClick={() => void save(key, file)}
            />
          </li>
        )
      })}
    </ul>
  )
}
