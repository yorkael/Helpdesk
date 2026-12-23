import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { DEMO_ACCOUNTS } from '../lib/demo/demoAccounts'
import { createFakeSession } from '../test/fakeSession'
import { LoginPage } from './LoginPage'

// The demo password comes from the build; each test decides whether this build has one.
const build = vi.hoisted(() => ({ demoPassword: undefined as string | undefined }))
vi.mock('../lib/demo/demoPassword', () => ({
  get demoPassword() {
    return build.demoPassword
  },
}))

const DEMO_PASSWORD = 'value-for-this-test'
const agent = DEMO_ACCOUNTS.find((account) => account.role === 'Agent')!

function renderLogin() {
  const fake = createFakeSession('anonymous', null, null)
  render(
    <SessionContext value={fake.session}>
      <LoginPage />
    </SessionContext>,
  )
  return fake
}

describe('LoginPage with demo accounts', () => {
  beforeEach(() => {
    build.demoPassword = DEMO_PASSWORD
  })

  it('shows no demo accounts in a build without the demo password', () => {
    build.demoPassword = undefined
    renderLogin()

    expect(screen.queryByRole('region', { name: 'Demo accounts' })).not.toBeInTheDocument()
  })

  it('fills in the email and password of the chosen account', async () => {
    renderLogin()

    await userEvent.click(screen.getByRole('button', { name: `Use ${agent.name}` }))

    expect(screen.getByLabelText('Email')).toHaveValue(agent.email)
    expect(screen.getByLabelText('Password')).toHaveValue(DEMO_PASSWORD)
  })

  it('does not sign in by itself', async () => {
    const { manager } = renderLogin()

    await userEvent.click(screen.getByRole('button', { name: `Use ${agent.name}` }))

    expect(manager.login).not.toHaveBeenCalled()
  })

  it('moves the focus to Sign in, so the next key press signs in', async () => {
    renderLogin()

    await userEvent.click(screen.getByRole('button', { name: `Use ${agent.name}` }))

    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus()
  })

  // The earlier failure is a rejected login, and only its alert is checked, not its wording: the rules that decide
  // the wording and the local checks have their own tests and mutations.
  it('clears the message of an earlier attempt', async () => {
    const { manager } = renderLogin()
    manager.login.mockRejectedValueOnce(new ApiError(401, { status: 401 }))
    await userEvent.type(screen.getByLabelText('Email'), 'someone@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'not the password')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: `Use ${agent.name}` }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // A field error from the server, not from the local checks, so the rules of those checks cannot make it vanish.
  it('clears the field errors of an earlier attempt', async () => {
    const { manager } = renderLogin()
    manager.login.mockRejectedValueOnce(new ApiError(400, { status: 400, errors: { email: ['The email is not valid.'] } }))
    await userEvent.type(screen.getByLabelText('Email'), 'someone@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'not the password')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeInvalid())

    await userEvent.click(screen.getByRole('button', { name: `Use ${agent.name}` }))

    expect(screen.getByLabelText('Email')).toBeValid()
  })

  it('never shows the password as text', async () => {
    renderLogin()

    await userEvent.click(screen.getByRole('button', { name: `Use ${agent.name}` }))

    // The masked password field is LoginPage.test's to check; here only the text of the page.
    expect(document.body.textContent).not.toContain(DEMO_PASSWORD)
  })
})
