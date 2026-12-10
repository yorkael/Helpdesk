import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useApiClient } from '../app/session/sessionContext'
import { ticketListPath, type TicketListParams } from '../lib/tickets/listParams'
import type { PagedResponse, TicketListItem } from '../lib/tickets/types'

// One page of the tickets the API lets the user see: the ticket list and a client's home share it, so the same
// params share one cache entry, and marking ['tickets'] stale reaches both.
export function useTicketList(params: TicketListParams) {
  const api = useApiClient()
  return useQuery({
    queryKey: ['tickets', params],
    queryFn: ({ signal }) => api.request<PagedResponse<TicketListItem>>(ticketListPath(params), { signal }),
    // The rows of the page left stay on screen, marked busy, until the next page arrives.
    placeholderData: keepPreviousData,
  })
}
