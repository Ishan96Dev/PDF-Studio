// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactElement } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  Button,
  Checkbox,
  ColorPicker,
  IconButton,
  NumberInput,
  RadioGroup,
  SearchBox,
  Slider,
  TextInput,
  Toggle
} from '../../src/renderer/src/ui'

beforeAll(() => {
  // Radix measures the slider thumb; jsdom has no ResizeObserver.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})
afterEach(cleanup)

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' }
]
const swatches = ['#C2412D', '#0F766E']

// Feeds onChange back into value, as a real parent would.
function Held<T>({
  initial,
  onChange,
  children
}: {
  initial: T
  onChange: (v: T) => void
  children: (value: T, set: (v: T) => void) => ReactElement
}) {
  const [value, setValue] = useState(initial)
  return children(value, (next) => {
    setValue(next)
    onChange(next)
  })
}

function number(onChange: (v: number) => void, initial = 5, step?: number) {
  render(
    <Held initial={initial} onChange={onChange}>
      {(value, set) => <NumberInput label="Pages" value={value} onChange={set} min={1} max={10} step={step} />}
    </Held>
  )
  return screen.getByRole('spinbutton', { name: 'Pages' }) as HTMLInputElement
}

describe('accessible names', () => {
  it('finds every control by its label', () => {
    const noop = () => {}
    render(
      <>
        <Button label="Open file" onClick={noop} icon={<svg />} />
        <IconButton label="Zoom in" icon={<svg />} onClick={noop} />
        <TextInput label="Title" value="" onChange={noop} />
        <NumberInput label="Copies" value={1} onChange={noop} min={1} max={9} />
        <SearchBox label="Search document" value="" onChange={noop} />
        <Checkbox label="Match case" checked={false} onChange={noop} />
        <RadioGroup label="Layout" value="a" onChange={noop} options={options} />
        <Toggle label="Show rulers" checked={false} onChange={noop} />
        <Slider label="Opacity" value={50} onChange={noop} min={0} max={100} />
        <ColorPicker label="Ink" value="#C2412D" onChange={noop} swatches={swatches} />
      </>
    )
    screen.getByRole('button', { name: 'Open file' })
    screen.getByRole('button', { name: 'Zoom in' })
    screen.getByRole('textbox', { name: 'Title' })
    screen.getByRole('spinbutton', { name: 'Copies' })
    screen.getByRole('searchbox', { name: 'Search document' })
    screen.getByRole('checkbox', { name: 'Match case' })
    screen.getByRole('radiogroup', { name: 'Layout' })
    screen.getByRole('radio', { name: 'Beta' })
    screen.getByRole('switch', { name: 'Show rulers' })
    screen.getByRole('slider', { name: 'Opacity' })
    screen.getByRole('radiogroup', { name: 'Ink' })
    screen.getByRole('radio', { name: '#0F766E' })
    screen.getByRole('textbox', { name: 'Ink hex value' })
  })
})

describe('interaction', () => {
  it('Space toggles Checkbox and Toggle', async () => {
    const user = userEvent.setup()
    const check = vi.fn()
    const toggle = vi.fn()
    render(
      <>
        <Checkbox label="Match case" checked={false} onChange={check} />
        <Toggle label="Show rulers" checked={false} onChange={toggle} />
      </>
    )
    screen.getByRole('checkbox').focus()
    await user.keyboard(' ')
    screen.getByRole('switch').focus()
    await user.keyboard(' ')
    expect(check.mock.calls).toEqual([[true]])
    expect(toggle.mock.calls).toEqual([[true]])
  })

  it('buttons fire, and IconButton reports pressed only when it is a toggle', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <>
        <Button label="Go" onClick={onClick} />
        <IconButton label="Pan" icon={<svg />} pressed onClick={onClick} />
        <IconButton label="Print" icon={<svg />} onClick={onClick} />
      </>
    )
    await user.click(screen.getByRole('button', { name: 'Go' }))
    await user.click(screen.getByRole('button', { name: 'Pan', pressed: true }))
    expect(screen.getByRole('button', { name: 'Print' }).hasAttribute('aria-pressed')).toBe(false)
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('RadioGroup, Slider and swatches report the new value', async () => {
    const user = userEvent.setup()
    const radio = vi.fn()
    const slide = vi.fn()
    const color = vi.fn()
    render(
      <>
        <RadioGroup label="Layout" value="a" onChange={radio} options={options} />
        <Slider label="Opacity" value={50} onChange={slide} min={0} max={100} />
        <ColorPicker label="Ink" value="#c2412d" onChange={color} swatches={swatches} />
      </>
    )
    await user.click(screen.getByRole('radio', { name: 'Beta' }))
    screen.getByRole('slider').focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: '#C2412D' }).getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('radio', { name: '#0F766E' }))
    expect(radio.mock.calls).toEqual([['b']])
    expect(slide.mock.calls).toEqual([[51]])
    expect(color.mock.calls).toEqual([['#0F766E']])
  })

  it('SearchBox types, and clears by button and by Escape', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Held initial="" onChange={onChange}>
        {(value, set) => <SearchBox label="Find" value={value} onChange={set} />}
      </Held>
    )
    const box = screen.getByRole('searchbox') as HTMLInputElement
    expect(screen.queryByRole('button', { name: 'Clear find' })).toBeNull()
    await user.type(box, 'ab')
    await user.click(screen.getByRole('button', { name: 'Clear find' }))
    expect(box.value).toBe('')
    expect(document.activeElement).toBe(box)
    await user.type(box, 'c')
    await user.keyboard('{Escape}')
    expect(box.value).toBe('')
  })
})

describe('NumberInput', () => {
  it('clamps typed values to the range on blur', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const input = number(onChange)
    await user.clear(input)
    await user.type(input, '99')
    await user.tab()
    expect(onChange.mock.calls).toEqual([[10]])
    expect(input.value).toBe('10')
    await user.clear(input)
    await user.type(input, '-4{Enter}')
    expect(onChange).toHaveBeenLastCalledWith(1)
  })

  it.each(['abc', '', '  '])('keeps the old value for %j', async (text) => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const input = number(onChange)
    await user.clear(input)
    if (text) await user.type(input, text)
    await user.tab()
    expect(onChange).not.toHaveBeenCalled()
    expect(input.value).toBe('5')
  })

  it('steps with arrows and buttons, stopping at the limits', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const input = number(onChange, 9, 3)
    input.focus()
    await user.keyboard('{ArrowUp}')
    expect(input.value).toBe('10')
    expect((screen.getByRole('button', { name: 'Increase pages' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Decrease pages' }))
    expect(input.value).toBe('7')
    expect(onChange.mock.calls).toEqual([[10], [7]])
  })
})

describe('NumberInput with uncommitted text', () => {
  it.each([
    ['{ArrowUp}', 8],
    ['{ArrowDown}', 6]
  ])('%s steps from the typed value', async (key, expected) => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const input = number(onChange)
    await user.clear(input)
    await user.type(input, `7${key}`)
    expect(onChange.mock.calls).toEqual([[expected]])
    expect(input.value).toBe(String(expected))
  })

  it('steps from the current value when the text is not a number', async () => {
    const user = userEvent.setup()
    const input = number(vi.fn())
    await user.clear(input)
    await user.type(input, 'abc{ArrowUp}')
    expect(input.value).toBe('6')
  })
})

describe('ColorPicker hex field', () => {
  it('normalises a valid hex and flags an invalid one', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<ColorPicker label="Ink" value="#C2412D" onChange={onChange} swatches={swatches} />)
    const hex = screen.getByRole('textbox') as HTMLInputElement
    await user.clear(hex)
    await user.type(hex, 'zz{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    expect(hex.getAttribute('aria-invalid')).toBe('true')
    await user.clear(hex)
    await user.type(hex, '1a2b3c{Enter}')
    expect(onChange.mock.calls).toEqual([['#1A2B3C']])
    expect(hex.hasAttribute('aria-invalid')).toBe(false)
  })

  it.each(['Escape', 'swatch', 'selected swatch'])('an error dropped by %s does not return on the next keystroke', async (how) => {
    const user = userEvent.setup()
    render(<ColorPicker label="Ink" value="#C2412D" onChange={() => {}} swatches={swatches} />)
    const hex = screen.getByRole('textbox')
    await user.type(hex, 'zz{Enter}')
    if (how === 'Escape') await user.keyboard('{Escape}')
    else await user.click(screen.getByRole('radio', { name: how === 'swatch' ? '#0F766E' : '#C2412D' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.type(hex, '1')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Escape drops an invalid entry and its error', async () => {
    const user = userEvent.setup()
    render(<ColorPicker label="Ink" value="#C2412D" onChange={() => {}} swatches={swatches} />)
    const hex = screen.getByRole('textbox') as HTMLInputElement
    await user.clear(hex)
    await user.type(hex, 'zz{Enter}{Escape}')
    expect(hex.value).toBe('#C2412D')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(hex.hasAttribute('aria-invalid')).toBe(false)
  })
})

describe('errors', () => {
  it.each([
    ['textbox', TextInput],
    ['searchbox', SearchBox]
  ] as const)('%s with an error is invalid and described by the text', (role, Control) => {
    render(<Control label="Name" value="" onChange={() => {}} error="Name is required" />)
    const input = screen.getByRole(role)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const described = document.getElementById(input.getAttribute('aria-describedby')!)
    expect(described?.textContent).toBe('Name is required')
  })
})

describe('disabled', () => {
  it('fires nothing', async () => {
    const user = userEvent.setup()
    const fired = vi.fn()
    render(
      <>
        <Button label="Open" onClick={fired} disabled />
        <IconButton label="Zoom" icon={<svg />} onClick={fired} disabled />
        <TextInput label="Title" value="" onChange={fired} disabled />
        <NumberInput label="Copies" value={2} onChange={fired} min={1} max={9} disabled />
        <SearchBox label="Find" value="x" onChange={fired} disabled />
        <Checkbox label="Case" checked={false} onChange={fired} disabled />
        <RadioGroup label="Layout" value="a" onChange={fired} options={options} disabled />
        <Toggle label="Rulers" checked={false} onChange={fired} disabled />
        <Slider label="Opacity" value={50} onChange={fired} min={0} max={100} disabled />
        <ColorPicker label="Ink" value="#C2412D" onChange={fired} swatches={swatches} disabled />
      </>
    )
    const controls = [
      ...screen.getAllByRole('button'),
      ...screen.getAllByRole('textbox'),
      screen.getByRole('spinbutton'),
      screen.getByRole('searchbox'),
      screen.getByRole('checkbox'),
      ...screen.getAllByRole('radio'),
      screen.getByRole('switch'),
      screen.getByRole('slider')
    ]
    for (const control of controls) {
      await user.click(control)
      control.focus()
      await user.keyboard(' {Enter}{ArrowUp}{ArrowRight}{Escape}a')
      await user.tab()
    }
    expect(fired).not.toHaveBeenCalled()
  })
})
