import type { RouteObject } from 'react-router'
import { HomePage } from '../pages/HomePage'
import { LoginPage } from '../pages/LoginPage'
import { NewTicketPage } from '../pages/NewTicketPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { TicketDetailPage } from '../pages/TicketDetailPage'
import { TicketListPage } from '../pages/TicketListPage'
import { AppLayout } from './AppLayout'
import { RedirectIfAuthenticated } from './guards/RedirectIfAuthenticated'
import { RequireAuth } from './guards/RequireAuth'
import { RequireClient } from './guards/RequireClient'
import { RequireStaff } from './guards/RequireStaff'

// Keep the condition inline at module level: the production build replaces it with false and drops the
// dynamic import with it, so the gallery never reaches dist/.
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [{ path: 'dev/gallery', lazy: async () => ({ Component: (await import('../dev/Gallery')).Gallery }) }]
  : []

export const routes: RouteObject[] = [
  {
    path: '/',
    Component: AppLayout,
    children: [
      { Component: RedirectIfAuthenticated, children: [{ path: 'login', Component: LoginPage }] },
      ...devRoutes,
      // Unknown paths too: a signed-out visitor sees the login page, not which pages exist.
      {
        Component: RequireAuth,
        children: [
          { index: true, Component: HomePage },
          // Exactly /tickets and /tickets/<id>: a deeper path such as /tickets/<id>/x falls through to not found.
          { Component: RequireStaff, children: [{ path: 'tickets', Component: TicketListPage }] },
          // The API lets only a client create a ticket. A static segment wins over :ticketId whatever the order.
          { Component: RequireClient, children: [{ path: 'tickets/new', Component: NewTicketPage }] },
          // Outside the staff guard: a client reads their own tickets, and the API decides which ones.
          { path: 'tickets/:ticketId', Component: TicketDetailPage },
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
]
