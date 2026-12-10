import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '../app/session/sessionContext'

// GET /api/categories (CategoryResponse in Helpdesk.Application): every category, ordered by name.
export interface Category {
  id: string
  name: string
}

/** The categories, shared by every screen that offers them. Any signed-in user may read them. */
export function useCategories() {
  const api = useApiClient()
  return useQuery({
    queryKey: ['categories'],
    queryFn: ({ signal }) => api.request<Category[]>('/api/categories', { signal }),
  })
}
