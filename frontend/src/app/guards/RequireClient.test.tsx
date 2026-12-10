import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RequireClient } from './RequireClient'
import { RequireRole } from './RequireRole'

// RequireRole has its own tests; here it is replaced so a change in it cannot fail this one too.
vi.mock('./RequireRole', () => ({ RequireRole: vi.fn<typeof RequireRole>(() => <p>Guarded</p>) }))

describe('RequireClient', () => {
  it('allows only clients', () => {
    render(<RequireClient />)

    expect(vi.mocked(RequireRole).mock.calls.map(([props]) => props)).toEqual([{ allow: ['Client'] }])
  })
})
