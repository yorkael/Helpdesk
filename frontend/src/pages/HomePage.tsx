import { Link } from 'react-router'
import { useSessionState } from '../app/session/sessionContext'
import { newTicketLink } from '../lib/tickets/paths'

export function HomePage() {
  const user = useSessionState((state) => state.user)

  return (
    <div className="py-16 text-center">
      <h1 className="text-4xl text-ink">Helpdesk</h1>
      <p className="mt-2 text-muted">Support ticket system</p>
      {user && (
        <p className="mt-6 text-ink">
          Signed in as {user.name} ({user.role})
        </p>
      )}
      {/* The API lets only a client create a ticket. A link, not a button: it leads to a page. */}
      {user?.role === 'Client' && (
        <Link
          to={newTicketLink()}
          className="mt-6 inline-grid h-10 place-items-center rounded-control bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover"
        >
          New ticket
        </Link>
      )}
    </div>
  )
}
