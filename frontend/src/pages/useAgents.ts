import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '../app/session/sessionContext'
import type { CurrentUser } from '../lib/auth/types'

// GET /api/agents (AgentResponse in Helpdesk.Application): the active agents, ordered by name.
export interface Agent {
  id: string
  name: string
}

/**
 * The active agents, shared by every screen that offers them. Only an admin may read them: the API answers 403 to
 * anyone else, so for anyone else the query never runs.
 */
export function useAgents(viewer: CurrentUser) {
  const api = useApiClient()
  return useQuery({
    queryKey: ['agents'],
    queryFn: ({ signal }) => api.request<Agent[]>('/api/agents', { signal }),
    enabled: viewer.role === 'Admin',
  })
}
