// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Gallery } from '../../src/renderer/src/app/Gallery'
import {
  Button,
  CommandPalette,
  ContextMenu,
  DatePicker,
  Dialog,
  DropdownMenu,
  IconButton,
  ProgressBar,
  Select,
  Tabs,
  Toaster,
  Tooltip,
  toast,
  type Command,
  type MenuItem
} from '../../src/renderer/src/ui'

beforeAll(() => {
  // What Radix and cmdk use and jsdom lacks.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const options = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' }
]
const focused = () => document.activeElement
// Radix restores focus a tick after an overlay closes.
const focusReturnsTo = (el: Element) => waitFor(() => expect(focused()).toBe(el))

describe('Select', () => {
  it('opens and picks by keyboard', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Select label="Paper" value="a4" onChange={onChange} options={options} />)
    const trigger = screen.getByRole('combobox', { name: 'Paper' })
    expect(trigger.textContent).toBe('A4')
    trigger.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('listbox')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onChange.mock.calls).toEqual([['letter']])
    await focusReturnsTo(trigger)
  })
})

function menuItems(run = vi.fn()): MenuItem[] {
  return [
    { id: 'open', label: 'Open', shortcut: 'Ctrl+O', icon: <svg />, run },
    'separator',
    { id: 'print', label: 'Print', disabled: true, run: vi.fn() }
  ]
}

describe('DropdownMenu', () => {
  it('Escape closes it and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    render(<DropdownMenu trigger={<Button label="File" />} items={menuItems()} />)
    const trigger = screen.getByRole('button', { name: 'File' })
    trigger.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('menu')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    await focusReturnsTo(trigger)
  })

  it('runs the picked item and marks disabled ones', async () => {
    const user = userEvent.setup()
    const run = vi.fn()
    render(<DropdownMenu trigger={<IconButton label="More" icon={<svg />} />} items={menuItems(run)} />)
    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('menuitem', { name: 'Print' }).getAttribute('aria-disabled')).toBe('true')
    screen.getByRole('separator')
    expect(screen.getByRole('menuitem', { name: /Open/ }).textContent).toContain('Ctrl+O')
    await user.click(screen.getByRole('menuitem', { name: /Open/ }))
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1))
  })

  it('an item can open a dialog, and closing it returns focus to the menu trigger', async () => {
    const user = userEvent.setup()
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <DropdownMenu
            trigger={<Button label="File" />}
            items={[{ id: 'about', label: 'About', run: () => setOpen(true) }]}
          />
          <Dialog open={open} onClose={() => setOpen(false)} title="About" actions={<Button label="Done" />}>
            Text
          </Dialog>
        </>
      )
    }
    render(<Host />)
    const trigger = screen.getByRole('button', { name: 'File' })
    trigger.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('menu')
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'About' })
    await waitFor(() => expect(dialog.contains(focused())).toBe(true))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await focusReturnsTo(trigger)
  })
})

describe('ContextMenu', () => {
  it('opens on right click, and Escape returns focus to the trigger', async () => {
    const user = userEvent.setup()
    const run = vi.fn()
    render(<ContextMenu trigger={<Button label="Page" />} items={menuItems(run)} />)
    const trigger = screen.getByRole('button', { name: 'Page' })
    trigger.focus()
    fireEvent.contextMenu(trigger)
    await screen.findByRole('menu')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    await focusReturnsTo(trigger)
  })
})

describe('Dialog', () => {
  it('Escape closes it and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <Button label="Delete" onClick={() => setOpen(true)} />
          <Dialog
            open={open}
            onClose={() => {
              onClose()
              setOpen(false)
            }}
            title="Delete page?"
            actions={<Button label="Confirm" />}
          >
            This cannot be undone.
          </Dialog>
        </>
      )
    }
    render(<Host />)
    const trigger = screen.getByRole('button', { name: 'Delete' })
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Delete page?' })
    within(dialog).getByRole('button', { name: 'Confirm' })
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    await focusReturnsTo(trigger)
  })

  it('returns focus even when a child takes focus on opening', async () => {
    const user = userEvent.setup()
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <Button label="Rename" onClick={() => setOpen(true)} />
          <Dialog open={open} onClose={() => setOpen(false)} title="Rename" actions={null}>
            <input aria-label="New name" autoFocus />
          </Dialog>
        </>
      )
    }
    render(<Host />)
    const trigger = screen.getByRole('button', { name: 'Rename' })
    for (let time = 0; time < 2; time++) {
      await user.click(trigger)
      expect(focused()).toBe(screen.getByRole('textbox', { name: 'New name' }))
      await user.keyboard('{Escape}')
      await focusReturnsTo(trigger)
    }
  })

  it('has a close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="Info" actions={null}>
        Text
      </Dialog>
    )
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

function palette(run: (id: string) => void) {
  const commands: Command[] = [
    ['open', 'Open file'],
    ['thumbs', 'Show thumbnails'],
    ['marks', 'Show bookmarks'],
    ['zoom', 'Zoom in the document', 'magnify']
  ].map(([id, title, keyword]) => ({ id, title, keywords: keyword ? [keyword] : undefined, run: () => run(id) }))
  function Host() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <Button label="Commands" onClick={() => setOpen(true)} />
        <CommandPalette open={open} onClose={() => setOpen(false)} commands={commands} />
      </>
    )
  }
  render(<Host />)
  return screen.getByRole('button', { name: 'Commands' })
}

describe('CommandPalette', () => {
  it('typing "thumb" leaves only "Show thumbnails" and Enter runs it', async () => {
    const user = userEvent.setup()
    const run = vi.fn()
    const trigger = palette(run)
    await user.click(trigger)
    expect(screen.getAllByRole('option')).toHaveLength(4)
    await user.keyboard('thumb')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Show thumbnails'])
    await user.keyboard('{Enter}')
    await waitFor(() => expect(run.mock.calls).toEqual([['thumbs']]))
    expect(screen.queryByRole('dialog')).toBeNull()
    await focusReturnsTo(trigger)
  })

  it('matches keywords, says when nothing matches, and reopens empty', async () => {
    const user = userEvent.setup()
    const trigger = palette(vi.fn())
    await user.click(trigger)
    await user.keyboard('magni')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Zoom in the document'])
    await user.keyboard('zzz')
    expect(screen.queryByRole('option')).toBeNull()
    screen.getByText('No matching commands')
    await user.keyboard('{Escape}')
    await focusReturnsTo(trigger)
    await user.click(trigger)
    expect(screen.getAllByRole('option')).toHaveLength(4)
  })
})

describe('DatePicker', () => {
  function picker(initial: Date | null = null) {
    const onChange = vi.fn()
    function Host() {
      const [value, setValue] = useState(initial)
      return (
        <DatePicker
          label="Signed on"
          value={value}
          onChange={(d) => {
            setValue(d)
            onChange(d)
          }}
        />
      )
    }
    render(<Host />)
    return { onChange, trigger: screen.getByRole('button', { name: /Signed on/ }) }
  }

  it('selecting 15 January 2027 reports that local date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2027, 0, 1, 12))
    const user = userEvent.setup()
    const { onChange, trigger } = picker()
    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: /January 15th, 2027/ }))
    expect(onChange.mock.calls).toEqual([[new Date(2027, 0, 15)]])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger.textContent).toContain('2027')
    await focusReturnsTo(trigger)
  })

  it('jumps by the month and year dropdowns', async () => {
    const user = userEvent.setup()
    const { onChange, trigger } = picker(new Date(2027, 0, 15))
    await user.click(trigger)
    await user.click(screen.getByRole('combobox', { name: /year/i }))
    await user.click(screen.getByRole('option', { name: '2030' }))
    await user.click(screen.getByRole('combobox', { name: /month/i }))
    await user.click(screen.getByRole('option', { name: /^Mar/ }))
    await user.click(screen.getByRole('button', { name: /March 5th, 2030/ }))
    expect(onChange.mock.calls).toEqual([[new Date(2030, 2, 5)]])
  })

  it('opens on the chosen month, Escape returns focus, and the date can be cleared', async () => {
    const user = userEvent.setup()
    const { onChange, trigger } = picker(new Date(2031, 5, 9))
    await user.click(trigger)
    screen.getByRole('grid', { name: /June 2031/ })
    await user.keyboard('{Escape}')
    await focusReturnsTo(trigger)
    await user.click(screen.getByRole('button', { name: 'Clear signed on' }))
    expect(onChange.mock.calls).toEqual([[null]])
    expect(trigger.textContent).toContain('Select date')
  })
})

describe('Tabs, ProgressBar, Tooltip and Toast', () => {
  it('Tabs switch by arrow key', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Tabs
        label="Panel"
        value="a"
        onChange={onChange}
        tabs={[
          { value: 'a', label: 'Pages', content: 'First' },
          { value: 'b', label: 'Layers', content: 'Second' }
        ]}
      />
    )
    expect(screen.getByRole('tabpanel').textContent).toBe('First')
    screen.getByRole('tab', { name: 'Pages' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(onChange.mock.calls).toEqual([['b']])
  })

  it('ProgressBar reports its value, or none when indeterminate', () => {
    render(
      <>
        <ProgressBar label="Saving" value={40} />
        <ProgressBar label="Loading" />
      </>
    )
    expect(screen.getByRole('progressbar', { name: 'Saving' }).getAttribute('aria-valuenow')).toBe('40')
    expect(screen.getByRole('progressbar', { name: 'Loading' }).hasAttribute('aria-valuenow')).toBe(false)
  })

  it('Tooltip shows on focus and replaces the native title', async () => {
    const user = userEvent.setup()
    render(
      <Tooltip label="Zoom in">
        <IconButton label="Zoom in" icon={<svg />} />
      </Tooltip>
    )
    await user.tab()
    expect((await screen.findByRole('tooltip')).textContent).toContain('Zoom in')
    expect(screen.getByRole('button', { name: 'Zoom in' }).getAttribute('title')).toBe('')
  })

  it('toast() shows a message that can be dismissed', async () => {
    const user = userEvent.setup()
    render(<Toaster />)
    act(() => toast('Saved', 'success'))
    screen.getByText('Saved', { selector: '[data-toast-message]' })
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(screen.queryByText('Saved', { selector: '[data-toast-message]' })).toBeNull())
  })
})

describe('Gallery', () => {
  it('shows every control', () => {
    render(<Gallery />)
    for (const role of [
      'button',
      'textbox',
      'spinbutton',
      'searchbox',
      'checkbox',
      'radio',
      'switch',
      'slider',
      'combobox',
      'tab',
      'progressbar'
    ])
      expect(screen.getAllByRole(role).length, role).toBeGreaterThan(0)
    for (const name of ['Dropdown menu', 'Right-click here', 'Open dialog', 'Command palette', 'Success toast'])
      screen.getByRole('button', { name })
    screen.getByRole('button', { name: /Signing date/ })
  })
})
