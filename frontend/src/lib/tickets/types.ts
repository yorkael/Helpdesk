import type { TicketPriority } from '../ticket'

// GET /api/tickets as the API sends it (TicketListItem and PagedResponse in Helpdesk.Application).

export interface TicketListItem {
  id: string
  title: string
  // Plain strings, not TicketStatus and TicketPriority: the API may know values this build does not.
  status: string
  priority: string
  categoryId: string
  categoryName: string
  createdById: string
  createdByName: string
  assignedToId: string | null
  assignedToName: string | null
  /** ISO 8601, in UTC. */
  createdAt: string
}

// GET /api/tickets/{id} (TicketDetailResponse in Helpdesk.Application): the list item plus the description.
export interface TicketDetail extends TicketListItem {
  description: string
}

// GET /api/tickets/{id}/comments (CommentResponse in Helpdesk.Application), a list oldest first. A client only
// gets public comments: the API leaves the internal ones out.
export interface TicketComment {
  id: string
  ticketId: string
  authorId: string
  authorName: string
  content: string
  isInternal: boolean
  /** ISO 8601, in UTC. */
  createdAt: string
}

// POST /api/tickets/{id}/comments (CreateCommentRequest in Helpdesk.Application). isInternal is always sent: the
// API rejects a comment without it rather than guess.
export interface NewComment {
  content: string
  isInternal: boolean
}

// POST /api/tickets (CreateTicketRequest in Helpdesk.Application). Only a client may create a ticket.
export interface NewTicket {
  title: string
  description: string
  categoryId: string
  priority: TicketPriority
}

// The 201 answer (TicketResponse in Helpdesk.Application) has no names, so only the new ticket's id is read: its page
// loads the ticket itself.
export interface CreatedTicket {
  id: string
}

// GET /api/tickets/{id}/history (TicketHistoryEntryResponse in Helpdesk.Application), a list oldest first. Values
// as stored: status names for the status, user ids for the assignee with the users' names alongside.
export interface TicketHistoryEntry {
  id: string
  // "Status" or "AssignedToId" (AuditFields in Helpdesk.Domain); a newer API may record other fields.
  field: string
  oldValue: string | null
  newValue: string | null
  // For the assignee only: the users' names, or null when an id matches no user. Always null for other fields.
  oldValueName: string | null
  newValueName: string | null
  changedById: string
  changedByName: string
  /** ISO 8601, in UTC. */
  changedAt: string
}

export interface PagedResponse<T> {
  items: T[]
  page: number
  pageSize: number
  totalCount: number
}
