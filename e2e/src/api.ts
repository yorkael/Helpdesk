// Data for the tests, made through the API as each role would make it, never through the database. Every title
// carries a token unique to the run and to the call, so a search or a filter only ever finds the tests' own tickets.
import { randomBytes } from 'node:crypto'
import { expect, request, type APIRequestContext } from '@playwright/test'
import { password, runId, type Account } from './accounts.ts'
import { baseUrl } from './baseUrl.ts'

export interface Ticket {
  id: string
  title: string
}

/** A token for titles: the run's id plus random letters, so no two test files ever share one. */
export function uniqueToken(): string {
  return `e2e${runId}${randomBytes(4).toString('hex')}`
}

/** An API client signed in as one account, as a separate session from any browser. */
export class ApiUser {
  private readonly http: APIRequestContext
  private readonly token: string
  readonly id: string

  private constructor(http: APIRequestContext, token: string, id: string) {
    this.http = http
    this.token = token
    this.id = id
  }

  static async signIn(who: Account): Promise<ApiUser> {
    const http = await request.newContext({ baseURL: baseUrl })
    const login = await http.post('/api/auth/login', { data: { email: who.email, password } })
    expect(login.status(), `signing in as ${who.role} through the API`).toBe(200)
    const { accessToken } = (await login.json()) as { accessToken: string }
    const me = await http.get('/api/auth/me', { headers: { Authorization: `Bearer ${accessToken}` } })
    expect(me.status(), 'reading /api/auth/me').toBe(200)
    const { id } = (await me.json()) as { id: string }
    return new ApiUser(http, accessToken, id)
  }

  private async send(method: 'GET' | 'POST' | 'PUT', path: string, expected: number, data?: object): Promise<unknown> {
    const response = await this.http.fetch(path, {
      method,
      data,
      headers: { Authorization: `Bearer ${this.token}` },
    })
    expect(response.status(), `${method} ${path}`).toBe(expected)
    return response.status() === 204 ? undefined : response.json()
  }

  /** Creates a ticket as this user, who must be a client, in the first category the API lists. */
  async createTicket(title: string, priority = 'Medium'): Promise<Ticket> {
    const [category] = (await this.send('GET', '/api/categories', 200)) as { id: string }[]
    const created = (await this.send('POST', '/api/tickets', 201, {
      title,
      description: `Created by the end-to-end tests: ${title}`,
      categoryId: category.id,
      priority,
    })) as Ticket
    return { id: created.id, title: created.title }
  }

  async assign(ticket: Ticket, assigneeId: string): Promise<void> {
    await this.send('PUT', `/api/tickets/${ticket.id}/assignee`, 200, { assigneeId })
  }

  async setStatus(ticket: Ticket, status: string): Promise<void> {
    await this.send('PUT', `/api/tickets/${ticket.id}/status`, 200, { status })
  }

  async comment(ticket: Ticket, content: string, isInternal = false): Promise<void> {
    await this.send('POST', `/api/tickets/${ticket.id}/comments`, 201, { content, isInternal })
  }

  async dispose(): Promise<void> {
    await this.http.dispose()
  }
}
