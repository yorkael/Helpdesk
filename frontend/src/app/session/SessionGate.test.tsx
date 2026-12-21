import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOADING_INDICATOR_DELAY_MS } from '../../lib/useDelayedFlag'
import type { AppSession } from './createAppSession'
import { createFakeSession } from '../../test/fakeSession'
import { SessionContext } from './sessionContext'
import { SessionGate } from './SessionGate'

function renderGate(session: AppSession) {
  render(
    <SessionContext value={session}>
      <SessionGate>
        <p>Signed-in content</p>
      </SessionGate>
    </SessionContext>,
  )
}

function waitOutTheDelay() {
  act(() => {
    vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
  })
}

describe('SessionGate', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows only a loading state while the session is restoring', () => {
    vi.useFakeTimers()
    renderGate(createFakeSession('restoring').session)
    const contentBefore = screen.queryByText('Signed-in content')

    waitOutTheDelay()

    expect(contentBefore, 'no routes during the wait').toBeNull()
    expect(screen.queryByText('Signed-in content'), 'no routes in the loading state').toBeNull()
    expect(screen.queryByText('Restoring your session…') !== null, 'the loading state shows').toBe(true)
  })

  it('waits before showing the loading state, so a quick restore never flashes it', () => {
    vi.useFakeTimers()
    renderGate(createFakeSession('restoring').session)
    const before = screen.queryByText('Restoring your session…')

    waitOutTheDelay()

    expect({ before, after: screen.queryByText('Restoring your session…') !== null }).toEqual({ before: null, after: true })
  })

  // A live region that appears with its text already in it is not reliably read, so the text is plain.
  it('says the session is restoring in plain text, not in a live region', () => {
    vi.useFakeTimers()
    renderGate(createFakeSession('restoring').session)

    waitOutTheDelay()

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('starts the restore over when the user retries after the server could not be reached', async () => {
    const user = userEvent.setup()
    const fake = createFakeSession('unreachable')
    renderGate(fake.session)
    expect(screen.getByRole('heading', { level: 1, name: "Can't reach the server" })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(fake.manager.retryRestore).toHaveBeenCalledOnce()
    expect(fake.manager.restore).not.toHaveBeenCalled()
  })

  it('shows the retry as loading while it runs', async () => {
    const user = userEvent.setup()
    const fake = createFakeSession('unreachable')
    // Neither settles, so the loading state cannot end whichever one the button calls.
    fake.manager.retryRestore.mockReturnValue(new Promise(() => {}))
    fake.manager.restore.mockReturnValue(new Promise(() => {}))
    renderGate(fake.session)

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(screen.getByRole('button', { name: 'Retrying…' })).toHaveAttribute('aria-busy', 'true')
  })
})
