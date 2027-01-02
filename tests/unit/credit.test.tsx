// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { Home } from '../../src/renderer/src/app/Home'

afterEach(cleanup)

describe('who made the app', () => {
  it('is said on Home', () => {
    window.studio = { listRecents: async () => [] } as unknown as typeof window.studio
    render(<Home />)
    screen.getByText('Created by Ishan Chakraborty')
  })

  it('is carried by the installer and the exe', () => {
    expect(JSON.parse(readFileSync('package.json', 'utf8')).author).toBe('Ishan Chakraborty')
    expect(readFileSync('electron-builder.yml', 'utf8')).toContain('copyright: Copyright © 2027 Ishan Chakraborty')
  })
})
