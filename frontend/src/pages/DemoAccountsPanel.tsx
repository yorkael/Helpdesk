import { useId } from 'react'
import type { DemoAccount } from '../lib/demo/demoAccounts'
import { Button } from '../ui/Button'

interface DemoAccountsPanelProps {
  accounts: readonly DemoAccount[]
  onUse: (account: DemoAccount) => void
}

/** The public demo's accounts. It never gets the password: the sign-in page fills that in itself. */
export function DemoAccountsPanel({ accounts, onUse }: DemoAccountsPanelProps) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border border-line-strong bg-surface p-4">
      <h2 id={headingId} className="text-lg text-ink">
        Demo accounts
      </h2>
      <p className="text-sm text-muted">This is a public demo. Choose an account to fill in the form, then sign in.</p>
      <ul className="flex flex-col gap-3">
        {accounts.map((account) => (
          <li key={account.email} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                {account.name} <span className="font-normal text-muted">({account.role})</span>
              </p>
              <p className="truncate text-sm text-muted">{account.email}</p>
            </div>
            <Button variant="secondary" onClick={() => onUse(account)}>
              Use {account.name}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
