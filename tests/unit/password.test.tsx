// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PasswordDialog } from '../../src/renderer/src/app/PasswordDialog'
import { useLoading, usePasswordPrompt } from '../../src/renderer/src/doc/session'
import { Loading } from '../../src/renderer/src/app/Loading'

vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf: vi.fn(), PasswordCancelled: class extends Error {} }))

afterEach(cleanup)

const show = (checking: boolean) => {
  const request = { name: 'a.pdf', retry: true, checking, answer: vi.fn(), cancel: vi.fn() }
  usePasswordPrompt.setState({ request })
  render(<PasswordDialog />)
  return request
}

describe('password dialog', () => {
  it('says the last password was wrong while it waits for another', () => {
    show(false)
    expect(screen.getByText('Wrong password')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('shows that it is checking, and takes no second password meanwhile', () => {
    show(true)
    expect(screen.queryByText('Wrong password')).toBeNull()
    expect(screen.getByRole('progressbar')).toBeTruthy()
    expect((screen.getByLabelText('Password', { selector: 'input' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Open' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it.each(['Cancel', 'Close'])('%s stops the load while it is checking', async (name) => {
    const request = show(true)
    await userEvent.click(screen.getByRole('button', { name }))
    expect(request.cancel).toHaveBeenCalled()
  })

  it('Escape stops the load while it is checking', async () => {
    const request = show(true)
    await userEvent.keyboard('{Escape}')
    expect(request.cancel).toHaveBeenCalled()
  })
})

describe('loading indicator', () => {
  it('names the file being opened, and stays out of the way of the password dialog', () => {
    usePasswordPrompt.setState({ request: null })
    useLoading.setState({ files: [{ id: 1, name: 'big.pdf' }] })
    render(<Loading />)
    expect(screen.getByRole('progressbar', { name: 'Opening big.pdf' })).toBeTruthy()
    act(() => usePasswordPrompt.setState({ request: { name: 'big.pdf', retry: false, checking: false, answer: vi.fn(), cancel: vi.fn() } }))
    expect(screen.queryByRole('progressbar')).toBeNull()
    act(() => {
      usePasswordPrompt.setState({ request: null })
      useLoading.setState({ files: [] })
    })
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
