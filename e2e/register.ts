// Registers the run's accounts through the API, as the browser would reach it (through the web server's proxy).
// Run by run.ps1 with Node alone, before the staff accounts are promoted. Prints no address or password.
import { accounts, password } from './src/accounts.ts'
import { baseUrl } from './src/baseUrl.ts'

for (const account of Object.values(accounts)) {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: account.name, email: account.email, password }),
  })
  if (response.status !== 201) {
    throw new Error(`Registering the ${account.role} account answered ${response.status}`)
  }
}
console.log(`Registered ${Object.keys(accounts).length} accounts.`)
