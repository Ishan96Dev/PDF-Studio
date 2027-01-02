import { Download, ListChecks, ScanText } from 'lucide-react'
import { runBusy } from '../../app/busy'
import { useSessions, type Session } from '../../doc/session'
import { Button, toast } from '../../ui'
import type { PageOverlayProps } from '../overlay'
import { showTask } from '../show'
import { checkDocument, GROUPS, report } from './check'
import styles from './inspect.module.css'
import { stamp, useCheck, useScan } from './store'
import type { Finding } from './structure'

const SEVERITY = { problem: 'Problem', warning: 'Warning', note: 'Note' }

function choose(session: Session, finding: Finding, open: boolean): void {
  useCheck.setState({ selected: open ? '' : finding.id })
  if (!open && finding.page) useSessions.getState().update(session.id, { page: finding.page, reader: false })
}

export function CheckPanel({ session }: { session: Session }) {
  const { key, findings, selected } = useCheck()
  const ready = key === stamp(session)

  const run = async (): Promise<void> => {
    const found = await runBusy('Checking', (signal, progress) => checkDocument(session, signal, progress))
    if (!found) return
    useCheck.setState({ key: stamp(session), findings: found, selected: '' })
  }
  const save = async (): Promise<void> => {
    const name = `${session.name.replace(/\.pdf$/i, '')} check.txt`
    const bytes = new TextEncoder().encode(report(session.name, findings))
    if (await window.studio.exportFile(name, bytes, session.path || undefined)) toast('Report saved.', 'success')
  }

  return (
    <>
      <p className={styles.muted}>
        Looks for text hidden under boxes, leftover information, missing fonts and basic accessibility problems.
      </p>
      <div className={styles.stack}>
        <Button variant="primary" label={ready ? 'Check again' : 'Check document'} icon={<ListChecks />} onClick={() => void run()} />
        {ready && (
          <Button
            label="Save report"
            icon={<Download />}
            onClick={() => void save().catch((error) => toast((error as Error).message, 'error'))}
          />
        )}
      </div>
      {ready &&
        GROUPS.map(({ id, title }) => {
          const mine = findings.filter((f) => f.group === id)
          return (
            <section key={id} className={styles.group}>
              <h3>
                {title} <span>{mine.length || ''}</span>
              </h3>
              {!mine.length && <p className={styles.muted}>Nothing found.</p>}
              {mine.map((finding) => {
                const open = finding.id === selected
                return (
                  <div key={finding.id} className={styles.finding} data-open={open || undefined}>
                    <button type="button" className={styles.item} aria-expanded={open} onClick={() => choose(session, finding, open)}>
                      <span className={styles.badge} data-tone={finding.severity}>
                        {SEVERITY[finding.severity]}
                      </span>
                      <span className={styles.itemTitle}>{finding.title}</span>
                    </button>
                    {open && (
                      <div className={styles.explain}>
                        <p data-selectable>{finding.detail}</p>
                        {finding.id === 'no-text' && (
                          <Button
                            label="Open Scan"
                            icon={<ScanText />}
                            onClick={() => {
                              useScan.setState({ tab: 'read' })
                              showTask('scan')
                            }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )
        })}
    </>
  )
}

// Marks where the hidden text is.
export function CheckOverlay({ session, page, toViewRect }: PageOverlayProps) {
  const { key, findings, selected } = useCheck()
  if (key !== stamp(session)) return null
  return findings
    .filter((f) => f.page === page && f.rects)
    .flatMap((f) =>
      f.rects!.map((rect, i) => (
        <span
          key={`${f.id}-${i}`}
          className={styles.mark}
          data-tone="removed"
          data-selected={f.id === selected || undefined}
          data-mark
          style={toViewRect(rect)}
        />
      ))
    )
}
