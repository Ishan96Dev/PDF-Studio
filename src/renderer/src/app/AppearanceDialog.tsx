import { useEffect, useState } from 'react'
import type { Appearance } from '../../../shared/api'
import { applyAppearance } from '../theme/theme'
import { Button, Dialog, RadioGroup, toast } from '../ui'
import styles from './AppearanceDialog.module.css'
import { useUi } from './commands'
import { CREDIT } from './credit'

const GROUPS: { key: keyof Appearance; label: string; options: string[] }[] = [
  { key: 'mode', label: 'Theme', options: ['light', 'dark', 'system'] },
  { key: 'accent', label: 'Accent', options: ['coral', 'teal', 'violet', 'amber'] },
  { key: 'density', label: 'Density', options: ['comfortable', 'compact'] },
  { key: 'background', label: 'Background', options: ['plain', 'grain', 'dots'] }
]

const named = (value: string) => ({ value, label: value[0].toUpperCase() + value.slice(1) })

export function AppearanceDialog() {
  const open = useUi((s) => s.appearance)
  const [look, setLook] = useState<Appearance>()
  const close = (): void => useUi.setState({ appearance: false })

  useEffect(() => {
    if (open) void window.studio.getAppearance().then(setLook).catch(console.error)
  }, [open])

  // Each choice is saved and shown at once.
  const choose = (change: Partial<Appearance>): void => {
    const next = { ...look!, ...change }
    setLook(next)
    window.studio
      .setAppearance(next)
      // A change of system theme that follows from this is picked up by initTheme.
      .then(() => applyAppearance(next, window.matchMedia('(prefers-color-scheme: dark)').matches))
      .catch(() => toast("The appearance couldn't be saved.", 'error'))
  }

  return (
    <Dialog open={open} onClose={close} title="Appearance" actions={<Button variant="primary" label="Done" onClick={close} />}>
      {look && (
        <div className={styles.groups}>
          {GROUPS.map((group) => (
            <RadioGroup
              key={group.key}
              label={group.label}
              value={look[group.key]}
              onChange={(value) => choose({ [group.key]: value })}
              options={group.options.map(named)}
            />
          ))}
          <section className={styles.about} aria-labelledby="about-app">
            <h3 id="about-app">About</h3>
            <p>PDF Studio. {CREDIT}.</p>
          </section>
        </div>
      )}
    </Dialog>
  )
}
