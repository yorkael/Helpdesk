import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { DemoAccount } from '../lib/demo/demoAccounts'
import { DemoAccountsPanel } from './DemoAccountsPanel'

const accounts: DemoAccount[] = [
  { name: 'Pat Admin', email: 'pat@example.com', role: 'Admin' },
  { name: 'Lee Client', email: 'lee@example.com', role: 'Client' },
]

describe('DemoAccountsPanel', () => {
  it('is a region named "Demo accounts" that tells the user what the buttons do', () => {
    render(<DemoAccountsPanel accounts={accounts} onUse={vi.fn<(account: DemoAccount) => void>()} />)

    const region = screen.getByRole('region', { name: 'Demo accounts' })
    expect(within(region).getByText('This is a public demo. Choose an account to fill in the form, then sign in.')).toBeInTheDocument()
  })

  it('lists each account with its name, role and email, and a plain button to use it', () => {
    render(<DemoAccountsPanel accounts={accounts} onUse={vi.fn<(account: DemoAccount) => void>()} />)

    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(accounts.length)
    accounts.forEach((account, index) => {
      const row = within(rows[index])
      expect(row.getByText(account.name)).toBeInTheDocument()
      expect(row.getByText(`(${account.role})`)).toBeInTheDocument()
      expect(row.getByText(account.email)).toBeInTheDocument()
      expect(row.getByRole('button', { name: `Use ${account.name}` })).toHaveAttribute('type', 'button')
    })
  })

  it('hands the chosen account to the page', async () => {
    const onUse = vi.fn<(account: DemoAccount) => void>()
    render(<DemoAccountsPanel accounts={accounts} onUse={onUse} />)

    await userEvent.click(screen.getByRole('button', { name: 'Use Lee Client' }))

    expect(onUse).toHaveBeenCalledExactlyOnceWith(accounts[1])
  })
})
