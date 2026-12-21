import { RequireRole } from './RequireRole'

// UX only, like RequireRole: the API checks every request. Only a client may create a ticket.
export function RequireClient() {
  return <RequireRole allow={['Client']} />
}
