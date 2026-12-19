// The accounts of one run. run.ps1 generates the run id and the password, register.ts creates the accounts, and
// run.ps1 promotes the staff ones by the role in their address: the address is the one place that says the role.
// The database is new for every run, so nothing here outlives it.

export type Role = 'Client' | 'Agent' | 'Admin'

export interface Account {
  name: string
  email: string
  role: Role
}

function fromEnvironment(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is not set: run the tests through e2e/run.ps1`)
  }
  return value
}

export const runId = fromEnvironment('E2E_RUN_ID')
export const password = fromEnvironment('E2E_PASSWORD')

const account = (name: string, role: Role, label: string): Account => ({
  name,
  role,
  email: `e2e-${label}-${runId}@example.test`,
})

export const accounts = {
  client: account('Casey Client', 'Client', 'client'),
  otherClient: account('Robin Client', 'Client', 'client2'),
  agent: account('Sam Agent', 'Agent', 'agent'),
  otherAgent: account('Kim Agent', 'Agent', 'agent2'),
  admin: account('Alex Admin', 'Admin', 'admin'),
} satisfies Record<string, Account>
