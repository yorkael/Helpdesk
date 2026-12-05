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

export interface PagedResponse<T> {
  items: T[]
  page: number
  pageSize: number
  totalCount: number
}
