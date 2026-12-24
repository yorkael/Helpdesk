import { describe, expect, it } from 'vitest'
import { demoPasswordFrom } from './demoPassword'

describe('demoPasswordFrom', () => {
  it('gives no password when the variable is missing, empty or blank', () => {
    const values = { missing: undefined, empty: '', blank: '   ' }

    const passwords = Object.entries(values).map(([kind, value]) => [kind, demoPasswordFrom({ VITE_DEMO_PASSWORD: value })])

    expect(passwords).toEqual([
      ['missing', undefined],
      ['empty', undefined],
      ['blank', undefined],
    ])
  })

  it('gives the password without surrounding spaces', () => {
    expect(demoPasswordFrom({ VITE_DEMO_PASSWORD: '  demo-value  ' })).toBe('demo-value')
  })
})
