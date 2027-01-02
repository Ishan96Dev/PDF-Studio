import { Button, Dialog, toast } from '../ui'
import styles from './PageView.module.css'
import { useView } from './state'

// Nothing leaves the app without the user seeing where to and saying yes.
export function LinkDialog() {
  const { url, open } = useView((s) => s.link)
  const close = (): void => useView.setState({ link: { url, open: false } })
  const go = (): void => {
    close()
    window.studio.openLink(url).catch((error) => {
      console.error(error)
      toast("The link couldn't be opened.", 'error')
    })
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Open this link?"
      actions={
        <>
          <Button label="Cancel" onClick={close} />
          <Button label="Open link" variant="primary" onClick={go} />
        </>
      }
    >
      <p className={styles.ask}>The document links to this address. It will open outside PDF Studio.</p>
      <p className={styles.address}>{url}</p>
    </Dialog>
  )
}
