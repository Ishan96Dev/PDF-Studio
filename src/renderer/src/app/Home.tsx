import { BookOpen, ChevronRight, FileText, FlaskConical, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { RecentFile } from '../../../shared/api'
import { useRecents, useSessions } from '../doc/session'
import { Button, SearchBox, toast } from '../ui'
import { registry, type JobDef } from '../features/registry'
import { openFiles } from './commands'
import { CREDIT } from './credit'
import { runJobCard } from './jobs'
import styles from './Home.module.css'

const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

async function openRecent(path: string): Promise<void> {
  try {
    await useSessions.getState().open(await window.studio.openRecent(path))
  } catch (error) {
    toast((error as Error).message, 'error')
  }
  // Opening moves it up the list; a deleted file has left it.
  await useRecents.getState().refresh()
}

function Recent({ file }: { file: RecentFile }) {
  return (
    <li>
      <button type="button" className={styles.recent} title={file.path} onClick={() => void openRecent(file.path)}>
        <FileText className={styles.fileIcon} aria-hidden="true" />
        <span className={styles.file}>
          <span className={styles.name}>{file.name}</span>
          <span className={styles.path}>{file.path.slice(0, -file.name.length - 1)}</span>
        </span>
        <span className={styles.date}>{date.format(file.openedAt)}</span>
        <ChevronRight className={styles.go} aria-hidden="true" />
      </button>
    </li>
  )
}

async function openSample(): Promise<void> {
  try {
    const { samplePacket } = await import('./sample')
    await useSessions.getState().openBytes('Sample tenancy packet.pdf', await samplePacket())
  } catch (error) {
    console.error(error)
    toast('The sample could not be made.', 'error')
  }
}

// A job as a large card that takes a click or dropped files.
function Job({ job }: { job: JobDef }) {
  const [over, setOver] = useState(false)
  const { id, title, blurb, icon: Icon } = job
  const run = (dropped?: File[]): void =>
    void runJobCard(job, dropped).catch((error) => {
      console.error(error)
      toast((error as Error).message, 'error')
    })
  return (
    <li>
      <button
        type="button"
        className={styles.job}
        data-drop-card={id}
        data-over={over || undefined}
        onClick={() => run()}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          // The window would open them as documents.
          event.stopPropagation()
          setOver(false)
          run([...event.dataTransfer.files])
        }}
      >
        <span className={styles.tile} aria-hidden="true">
          <Icon />
        </span>
        <span className={styles.jobTitle}>{title}</span>
        <span className={styles.blurb}>{blurb}</span>
      </button>
    </li>
  )
}

export function Home() {
  const { items, refresh } = useRecents()
  const [search, setSearch] = useState('')
  useEffect(() => void refresh().catch(console.error), [refresh])

  const words = search.trim().toLowerCase()
  const found = items.filter((file) => file.name.toLowerCase().includes(words))

  return (
    <div className={styles.home}>
      <header className={styles.intro}>
        <h1 className={styles.title}>Welcome to PDF Studio</h1>
        <p className={styles.subtitle}>Your documents stay on this computer.</p>
      </header>

      <section className={styles.task} aria-labelledby="task-read">
        <span className={styles.tile} aria-hidden="true">
          <BookOpen />
        </span>
        <div className={styles.about}>
          <h2 id="task-read" className={styles.heading}>
            Read
          </h2>
          <p className={styles.description}>Open a PDF, or drop files anywhere on this window.</p>
        </div>
        <span className={styles.keys}>
          <kbd>Ctrl</kbd>
          <kbd>O</kbd>
        </span>
        <Button label="Try with a sample" icon={<FlaskConical />} onClick={() => void openSample()} />
        <Button variant="primary" label="Open PDF" icon={<FolderOpen />} onClick={openFiles} />
      </section>

      {registry.jobs.length > 0 && (
        <section className={styles.tools} aria-labelledby="home-tools">
          <h2 id="home-tools" className={styles.heading}>
            Tools
          </h2>
          <ul className={styles.jobs} aria-label="Tools">
            {registry.jobs.map((job) => (
              <Job key={job.id} job={job} />
            ))}
          </ul>
        </section>
      )}

      <section className={styles.recents} aria-labelledby="recent-files">
        <div className={styles.bar}>
          <h2 id="recent-files" className={styles.heading}>
            Recent files
          </h2>
          {items.length > 0 && (
            <div className={styles.search}>
              <SearchBox label="Search recent files" value={search} onChange={setSearch} />
            </div>
          )}
        </div>
        <div className={styles.list}>
          {found.length > 0 ? (
            <ul aria-label="Recent files">
              {found.map((file) => (
                <Recent key={file.path} file={file} />
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>
              {items.length === 0 ? 'Files you open will be listed here.' : 'No recent files match'}
            </p>
          )}
        </div>
      </section>

      <p className={styles.credit}>{CREDIT}</p>
    </div>
  )
}
