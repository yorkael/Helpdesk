import { useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatches } from 'react-router'
import { STAFF_ROLES } from '../lib/auth/staff'
import { Button } from '../ui/Button'
import { pageTitle } from './pageTitle'
import { useSessionManager, useSessionState } from './session/sessionContext'

export function AppLayout() {
  const user = useSessionState((state) => (state.status === 'authenticated' ? state.user : null))
  const manager = useSessionManager()

  const title = pageTitle(useMatches())
  useEffect(() => {
    document.title = title
  }, [title])

  // A new page moves focus to its heading, which a screen reader then reads, as a full page load would start
  // from the top. Not on the first page, where focus already starts at the top, and not when only the query
  // changes: the filters and the pages of a list stay where the user is working. The page runs its own effects
  // first, so a page that already put focus on its heading keeps it there.
  const { pathname } = useLocation()
  const shownPath = useRef(pathname)
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (pathname === shownPath.current) {
      return
    }
    shownPath.current = pathname
    const heading = main.current?.querySelector('h1')
    if (heading) {
      // Headings are not focusable by default; -1 lets a script focus one without making it a tab stop.
      if (!heading.hasAttribute('tabindex')) {
        heading.setAttribute('tabindex', '-1')
      }
      heading.focus()
    } else {
      main.current?.focus()
    }
  }, [pathname])

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="fixed top-3 left-3 z-10 rounded-control border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-ink shadow-paper not-focus:sr-only"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-4 sm:gap-6">
            <Link to="/" className="font-display text-lg font-bold tracking-tight text-ink">
              Helpdesk
            </Link>
            {/* A link only for the roles the route lets in; NavLink marks the current page with aria-current. */}
            {user && STAFF_ROLES.includes(user.role) && (
              <nav aria-label="Main">
                <NavLink to="/tickets" className="text-sm font-semibold text-muted aria-[current=page]:text-ink">
                  Tickets
                </NavLink>
              </nav>
            )}
          </div>
          {/* No navigation here: RequireAuth sees the session end and sends the user to the login page. */}
          {user && (
            <div className="flex min-w-0 items-center gap-3">
              {/* Below 360 px there is little room for the name, so it stays for screen readers alone. */}
              <span className="truncate text-sm text-muted max-[360px]:sr-only">{user.name}</span>
              <Button variant="secondary" onClick={() => void manager.logout()}>
                Sign out
              </Button>
            </div>
          )}
        </div>
      </header>
      {/* tabIndex -1 lets the skip link move focus here; the main region itself is not a tab stop. */}
      <main ref={main} id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 focus:outline-none sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}
