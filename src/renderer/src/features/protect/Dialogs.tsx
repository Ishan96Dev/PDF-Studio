// Passwords, metadata, signing, checking signatures, and headers and watermarks.
import { FileKey, ImagePlus } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { OpenedFile } from '../../../../shared/api'
import { runBusy } from '../../app/busy'
import { applyEdit, commitBytes, prepare, saveAs } from '../../doc/edit'
import { useSessions, type Session } from '../../doc/session'
import { runTask } from '../../edit/client'
import type { EditOp } from '../../edit/types'
import { Button, Checkbox, ColorPicker, Dialog, NumberInput, Slider, TextInput, toast } from '../../ui'
import { parsePages } from './pages'
import { asPngOrJpeg } from './picture'
import styles from './protect.module.css'
import type { Permissions, readInfo } from './security'
import type { SignatureReport } from './sign'
import { useDialog } from './store'

type Props = { session: Session; close(): void }
type Info = Awaited<ReturnType<typeof readInfo>>

function Frame({ title, close, action, children }: { title: string; close(): void; action?: ReactNode; children: ReactNode }) {
  return (
    <Dialog
      open
      onClose={close}
      title={title}
      actions={
        <>
          <Button label={action ? 'Cancel' : 'Close'} onClick={close} />
          {action}
        </>
      }
    >
      <div className={styles.form}>{children}</div>
    </Dialog>
  )
}

async function change(session: Session, label: string, op: EditOp, done: string): Promise<void> {
  const ok = await runBusy(label, async (signal, progress) => {
    await applyEdit(session.id, op, { signal, progress })
    return true
  })
  if (ok) toast(done, 'success')
}

// What a task says about the document, read when its dialog opens.
function useTask<T>(name: string, session: Session, failed: string): T | undefined {
  const [result, setResult] = useState<T>()
  useEffect(() => {
    runTask<T>(name, { bytes: session.bytes, password: session.password })
      .then(setResult)
      .catch((error) => {
        console.error(error)
        toast(failed, 'error')
      })
  }, [name, session, failed])
  return result
}

const UNREAD = 'The details of this file could not be read.'

const PERMISSIONS: [keyof Permissions, string][] = [
  ['printing', 'Allow printing'],
  ['copying', 'Allow copying text and pictures'],
  ['modifying', 'Allow changing the document'],
  ['annotating', 'Allow comments'],
  ['fillingForms', 'Allow filling in forms'],
  ['documentAssembly', 'Allow adding, removing and turning pages']
]

function Password({ session, close }: Props) {
  const [open, setOpen] = useState('')
  const [again, setAgain] = useState('')
  const [owner, setOwner] = useState('')
  const [permissions, setPermissions] = useState<Permissions>({
    printing: true,
    copying: true,
    modifying: true,
    annotating: true,
    fillingForms: true,
    documentAssembly: true
  })
  const mismatch = again !== '' && again !== open
  const restricted = Object.values(permissions).some((v) => !v)
  const apply = (): void => {
    close()
    void change(
      session,
      'Protecting',
      { type: 'protect.setPassword', source: session.bytes, openPassword: open, ownerPassword: owner, permissions },
      'Protected. Save the document to keep it. A lost password cannot be recovered.'
    )
  }
  return (
    <Frame
      title="Password and permissions"
      close={close}
      action={<Button label="Protect" variant="primary" disabled={open !== again || (!open && !owner && !restricted)} onClick={apply} />}
    >
      <TextInput label="Password to open (optional)" type="password" value={open} onChange={setOpen} />
      <TextInput
        label="Type it again"
        type="password"
        value={again}
        onChange={setAgain}
        error={mismatch ? 'The passwords do not match' : undefined}
      />
      <TextInput label="Owner password (optional)" type="password" value={owner} onChange={setOwner} />
      <p className={styles.hint}>The owner password is needed to lift the limits below. Some PDF programs ignore limits.</p>
      <div className={styles.two}>
        {PERMISSIONS.map(([key, label]) => (
          <Checkbox key={key} label={label} checked={permissions[key]} onChange={(v) => setPermissions({ ...permissions, [key]: v })} />
        ))}
      </div>
    </Frame>
  )
}

function Unlock({ session, close }: Props) {
  const [password, setPassword] = useState('')
  const info = useTask<Info>('protect.info', session, UNREAD)
  const apply = (): void => {
    close()
    void change(
      session,
      'Removing the password',
      { type: 'protect.unlock', source: session.bytes, password },
      'Protection removed. Save the document to keep the change.'
    )
  }
  return (
    <Frame
      title="Remove password"
      close={close}
      action={info?.protected && <Button label="Remove" variant="primary" disabled={!password} onClick={apply} />}
    >
      {info && !info.protected && <p>This document is not protected.</p>}
      {info?.protected && (
        <>
          <p className={styles.hint}>Type the password of this file. To lift limits such as no printing, use the owner password.</p>
          <TextInput label="Password" type="password" value={password} onChange={setPassword} />
        </>
      )}
    </Frame>
  )
}

function Metadata({ session, close }: Props) {
  const info = useTask<Info>('protect.info', session, UNREAD)
  const apply = (): void => {
    close()
    void change(session, 'Removing metadata', { type: 'protect.removeMetadata' }, 'Metadata removed. Save the document to keep the change.')
  }
  return (
    <Frame title="Remove metadata" close={close} action={<Button label="Remove all" variant="primary" disabled={!info} onClick={apply} />}>
      {info && (
        <>
          {info.entries.length ? (
            <dl className={styles.facts} data-selectable>
              {info.entries.map(([name, value]) => (
                <div key={name} style={{ display: 'contents' }}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>No title, author or dates are recorded.</p>
          )}
          <p className={styles.hint}>
            {info.xmp ? 'An extended metadata record is also present. ' : ''}
            Removing takes these out of the file, along with page thumbnails and private program data.
          </p>
        </>
      )}
    </Frame>
  )
}

function Sign({ session, close }: Props) {
  const [certificate, setCertificate] = useState<OpenedFile>()
  const [passphrase, setPassphrase] = useState('')
  const [reason, setReason] = useState('')
  const [location, setLocation] = useState('')
  const [stamp, setStamp] = useState(true)
  const pick = async (): Promise<void> => {
    const [file] = await window.studio.pickFiles('certificate')
    if (file) setCertificate(file)
  }
  const apply = async (): Promise<void> => {
    close()
    if (!(await prepare(session.id))) return
    const now = useSessions.getState().sessions.find((s) => s.id === session.id)
    if (!now) return
    const signer = await runBusy('Signing', async (signal) => {
      const result = await runTask<{ bytes: Uint8Array; signer: string }>(
        'protect.sign',
        {
          bytes: now.bytes,
          certificate: certificate!.data,
          passphrase,
          reason,
          location,
          stampPage: stamp ? now.page : undefined
        },
        { signal }
      )
      await commitBytes(session.id, result.bytes, undefined, { signing: true })
      return result.signer
    })
    if (!signer) return
    toast(`Signed as ${signer}. Save it now; any later change breaks the signature.`, 'success')
    await saveAs(session.id, { marks: false }).catch((error) => {
      console.error(error)
      toast('The signed file was not saved.', 'error')
    })
  }
  return (
    <Frame
      title="Sign with certificate"
      close={close}
      action={<Button label="Sign and save" variant="primary" disabled={!certificate} onClick={() => void apply()} />}
    >
      <p className={styles.hint}>Make all other changes first. Signatures already in the file stop being valid.</p>
      <Button label="Choose certificate (.pfx, .p12)" icon={<FileKey />} onClick={() => void pick().catch(console.error)} />
      {certificate && <span data-certificate>{certificate.name}</span>}
      <TextInput label="Certificate password" type="password" value={passphrase} onChange={setPassphrase} />
      <TextInput label="Reason (optional)" value={reason} onChange={setReason} />
      <TextInput label="Location (optional)" value={location} onChange={setLocation} />
      <Checkbox label={`Show a stamp on page ${session.page}`} checked={stamp} onChange={setStamp} />
    </Frame>
  )
}

function Signatures({ session, close }: Props) {
  const reports = useTask<SignatureReport[]>('protect.signatures', session, 'The signatures could not be checked.')
  return (
    <Frame title="Signatures" close={close}>
      {!reports && <p>Checking…</p>}
      {reports?.length === 0 && <p>This document has no certificate signatures.</p>}
      {reports?.map((r, i) => (
        <div key={i} className={styles.card} data-selectable>
          <strong>{r.signer}</strong>
          <strong className={r.intact ? styles.good : styles.bad}>
            {r.intact ? 'Signed content is unchanged' : 'Not valid'}
          </strong>
          {r.intact && !r.coversAll && (
            <span className={styles.bad}>The file was added to after this signature; the additions are not signed.</span>
          )}
          <span>
            Issued by {r.issuer}
            {r.selfSigned ? ' (self-signed)' : ''}
          </span>
          {r.signedAt && <span>Signed {new Date(r.signedAt).toLocaleString()} (signer’s clock)</span>}
          {r.expired && <span className={styles.bad}>The certificate was not valid at that time.</span>}
          {r.problem && <span className={styles.bad}>{r.problem}</span>}
        </div>
      ))}
      {!!reports?.length && (
        <p className={styles.hint}>
          This checks that the content matches the signature. It does not check who issued the certificate or whether it was revoked.
        </p>
      )}
    </Frame>
  )
}

const SWATCHES = ['#000000', '#6B7280', '#C2412D', '#1D4ED8', '#0F766E']

type Three = [string, string, string]

function Places({ what, value, set }: { what: string; value: Three; set(v: Three): void }) {
  return (
    <div className={styles.three}>
      {['left', 'centre', 'right'].map((place, i) => (
        <TextInput
          key={place}
          label={`${what}, ${place}`}
          value={value[i]}
          onChange={(v) => set(value.map((old, at) => (at === i ? v : old)) as Three)}
        />
      ))}
    </div>
  )
}

function Stamp({ session, close }: Props) {
  const [header, setHeader] = useState<Three>(['', '', ''])
  const [footer, setFooter] = useState<Three>(['', '', ''])
  const [watermark, setWatermark] = useState('')
  const [image, setImage] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [opacity, setOpacity] = useState(25)
  const [angle, setAngle] = useState(45)
  const [big, setBig] = useState(60)
  const [size, setSize] = useState(10)
  const [color, setColor] = useState('#000000')
  const [range, setRange] = useState('')
  const pages = parsePages(range, session.doc.numPages)
  const empty = ![...header, ...footer, watermark].some((s) => s.trim()) && !image
  const pick = async (): Promise<void> => {
    const [file] = await window.studio.pickFiles('images')
    if (file) setImage({ name: file.name, bytes: (await asPngOrJpeg(file)).bytes })
  }
  const apply = (): void => {
    close()
    void change(
      session,
      'Adding to pages',
      {
        type: 'protect.stamp',
        header,
        footer,
        size,
        color,
        pages: pages!,
        watermark:
          watermark.trim() || image
            ? { text: watermark, image: image?.bytes, opacity: opacity / 100, angle, size: big }
            : undefined
      },
      'Added. Save the document to keep the change.'
    )
  }
  return (
    <Frame
      title="Header, footer and watermark"
      close={close}
      action={<Button label="Add" variant="primary" disabled={empty || !pages} onClick={apply} />}
    >
      <p className={styles.hint}>{'{page}'} is the page number and {'{pages}'} the number of pages.</p>
      <Places what="Header" value={header} set={setHeader} />
      <Places what="Footer" value={footer} set={setFooter} />
      <TextInput label="Watermark text" value={watermark} onChange={setWatermark} />
      <Button
        label="Watermark picture"
        icon={<ImagePlus />}
        onClick={() => void pick().catch((error) => toast(error.message, 'error'))}
      />
      {image && <span>{image.name}</span>}
      <Slider label="Watermark opacity (%)" value={opacity} onChange={setOpacity} min={5} max={100} />
      <Slider label="Watermark angle" value={angle} onChange={setAngle} min={-90} max={90} />
      <NumberInput label="Watermark size" value={big} onChange={setBig} min={8} max={200} />
      <p className={styles.hint}>Points for text; per cent of the page for a picture.</p>
      <NumberInput label="Header and footer size" value={size} onChange={setSize} min={6} max={36} />
      <ColorPicker label="Colour" value={color} onChange={setColor} swatches={SWATCHES} />
      <TextInput
        label="Pages (empty for all)"
        value={range}
        onChange={setRange}
        error={pages ? undefined : 'Use page numbers such as 1-3, 5'}
      />
    </Frame>
  )
}

const DIALOGS = { password: Password, unlock: Unlock, metadata: Metadata, sign: Sign, signatures: Signatures, stamp: Stamp }

export function ProtectDialogs() {
  const open = useDialog((s) => s.open)
  const session = useSessions((s) => s.sessions.find((x) => x.id === s.activeId))
  if (!open || !session) return null
  const Shown = DIALOGS[open]
  return <Shown key={`${session.id}-${open}`} session={session} close={() => useDialog.setState({ open: null })} />
}
