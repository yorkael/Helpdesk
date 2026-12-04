import type { Role } from '../auth/types'
import { readTicketListParams, writeTicketListParams } from './listParams'

/** The API's address for one ticket. */
export function ticketPath(ticketId: string): string {
  return `/api/tickets/${ticketId}`
}

/** The API's address for one ticket's comments. */
export function commentsPath(ticketId: string): string {
  return `/api/tickets/${ticketId}/comments`
}

/** The app's address for one ticket's page. */
export function ticketLink(ticketId: string): string {
  return `/tickets/${ticketId}`
}

export interface BackLink {
  to: string
  label: string
}

/**
 * Where a ticket page links back to. Staff go back to the list, with the filters and the page it was opened from
 * when the history entry holds them; clients have no list and go home. The history state can hold anything (an
 * entry written by hand, or by another version of the app), so only a string is read, and only through the list's
 * own rules.
 */
export function listLinkFrom(state: unknown, role: Role): BackLink {
  if (role === 'Client') {
    return { to: '/', label: 'Back to home' }
  }
  const listSearch =
    typeof state === 'object' && state !== null && 'listSearch' in state && typeof state.listSearch === 'string'
      ? state.listSearch
      : ''
  const query = writeTicketListParams(readTicketListParams(new URLSearchParams(listSearch))).toString()
  return { to: query === '' ? '/tickets' : `/tickets?${query}`, label: 'Back to tickets' }
}
