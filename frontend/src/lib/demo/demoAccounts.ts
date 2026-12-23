import type { Role } from '../auth/types'

export interface DemoAccount {
  name: string
  email: string
  role: Role
}

/**
 * The demo accounts the sign-in page offers. They are the accounts that take the demo password in the backend's
 * DemoAccounts.cs; a backend test (DemoAccountsSyncTests) reads this file and fails if the two differ.
 */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { name: 'Alex Admin', email: 'alex.admin@example.com', role: 'Admin' },
  { name: 'Sam Agent', email: 'sam.agent@example.com', role: 'Agent' },
  { name: 'Sam Client', email: 'sam.client@example.com', role: 'Client' },
]
