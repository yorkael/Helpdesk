# Helpdesk

[![CI](https://github.com/yorkael/Helpdesk/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/yorkael/Helpdesk/actions/workflows/ci.yml)

A support ticket system built as a public portfolio project: a layered ASP.NET Core backend and a React frontend.

**Status:** Sprint 3 in progress. The backend API covers authentication, tickets, assignment, status changes, comments and audit history, and the whole stack (PostgreSQL, migrations, API and frontend) runs with Docker Compose. The React frontend covers signing in, the staff ticket list, the ticket page with its comments, staff actions and history, and a client's home page and new ticket form. Every pull request is built and tested by GitHub Actions. Still to come in Sprint 3: the fix for concurrent refreshes ([#43](https://github.com/yorkael/Helpdesk/issues/43)) and deployment ([#14](https://github.com/yorkael/Helpdesk/issues/14)).

## Tech stack

| Area | Technologies |
|---|---|
| Backend | ASP.NET Core on .NET 10, C#, EF Core, FluentValidation |
| Authentication | JWT bearer access tokens, rotating refresh tokens, role-based policies |
| Database | PostgreSQL 18 |
| Tests | xUnit, Testcontainers, WebApplicationFactory; Vitest, Testing Library and jsdom for the frontend |
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Zustand (session state only) |
| Tooling | pnpm, oxlint |
| Containers | Docker multi-stage images, Docker Compose, nginx |
| CI | GitHub Actions |

## Architecture

The backend follows a layered architecture. Dependencies point inward, so business rules never depend on the web framework or the database.

| Project | Responsibility | References |
|---|---|---|
| `Helpdesk.Domain` | Entities, enums and business rules | none |
| `Helpdesk.Application` | Use cases, DTOs, validators and repository interfaces | Domain |
| `Helpdesk.Infrastructure` | Implementations of the Application interfaces (persistence, password hashing, tokens) | Application, Domain |
| `Helpdesk.Api` | HTTP endpoints, authentication, error handling and composition root | Application, Infrastructure |
| `Helpdesk.Tests` | Unit and integration tests | Application, Api |

`Helpdesk.Domain` has no project or package references.

## Repository structure

```
.
├── backend/
│   ├── Helpdesk.sln
│   ├── Directory.Build.props   # shared settings: net10.0, nullable, warnings as errors
│   ├── Dockerfile              # API image (runtime), migrations runner (migrator), API plus migrations bundle (hosted, the default)
│   ├── Dockerfile.dockerignore # build context allow-list for backend/Dockerfile
│   ├── src/
│   │   ├── Helpdesk.Api/
│   │   ├── Helpdesk.Application/
│   │   ├── Helpdesk.Domain/
│   │   └── Helpdesk.Infrastructure/
│   └── tests/
│       └── Helpdesk.Tests/
├── frontend/                   # Vite + React + TypeScript + Tailwind CSS
│   ├── Dockerfile              # builds the app and serves it with unprivileged nginx
│   ├── .dockerignore           # build context allow-list
│   ├── .nvmrc                  # Node.js version used by CI
│   ├── nginx.conf              # static files, SPA fallback and /api/ proxy to the API
│   ├── index.html              # page shell, with a loading text until the script runs
│   ├── public/                 # favicon
│   └── src/
│       ├── app/                # router, layout, route guards, session wiring and query client
│       ├── dev/                # component gallery, development only
│       ├── lib/                # API client, session manager, ticket rules and helpers
│       ├── pages/              # the screens and their sections
│       ├── styles/             # design tokens and base styles
│       ├── test/               # test setup, fakes and helpers
│       └── ui/                 # UI primitives
├── e2e/                        # end-to-end tests with Playwright, run locally (see End-to-end tests)
├── docs/                       # project specification and plan
├── .github/workflows/ci.yml    # CI: backend, frontend and full stack checks
├── .env.example
├── docker-compose.yml          # PostgreSQL, migrations, API and frontend
├── dotnet-tools.json           # local .NET tools (dotnet-ef)
└── global.json                 # pins the .NET SDK to 10.x
```

## Getting started

### Prerequisites

- [.NET SDK 10](https://dotnet.microsoft.com/download/dotnet/10.0); the exact minimum is in `global.json`
- [Node.js](https://nodejs.org/) `^22.22.2 || ^24.15.0 || >=26.0.0`, the range jsdom 30 requires (Node 23 and 25 are excluded). The `engines` field in `frontend/package.json` only documents it: pnpm does not enforce it while the lockfile is up to date. CI and Docker use `frontend/.nvmrc`
- [pnpm](https://pnpm.io/installation) (the version is pinned in `frontend/package.json`)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (full stack, local database and integration tests)

### Environment variables

Copy the example file and fill in your local values:

```bash
cp .env.example .env
```

`.env` is ignored by Git. `docker compose` reads it; the API run with `dotnet run` does not (it uses user secrets, see below).

| Variable | Required | Used for |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Always: compose refuses to start without them | Database name and credentials; compose also builds the API connection string from them |
| `POSTGRES_PORT` | No (default `5432`) | Host port of the database, bound to `127.0.0.1` |
| `Jwt__SigningKey` | Full stack only, not for `docker compose up -d db` | JWT signing key: at least 32 random bytes encoded as base64 (see [JWT signing key](#jwt-signing-key)) |
| `API_PORT` | No (default `8080`) | Host port of the API, bound to `127.0.0.1` |
| `WEB_PORT` | No (default `8081`) | Host port of the frontend, bound to `127.0.0.1` |

### Run the full stack with Docker

Requires Docker Desktop. Copy `.env.example` to `.env`, fill in the `POSTGRES_*` values and generate a `Jwt__SigningKey`:

```bash
openssl rand -base64 48
```

Or in PowerShell 5.1 or 7:

```powershell
$bytes = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); [Convert]::ToBase64String($bytes)
```

Then, from the repository root:

```bash
docker compose up --build
```

| Service | URL | Notes |
|---|---|---|
| `web` | http://127.0.0.1:8081 | The frontend. It proxies `/api/` to the API, so the browser talks to a single origin |
| `api` | http://127.0.0.1:8080 | The API, running in `Production`: it does not expose the OpenAPI document. Its container healthcheck calls [`/health`](#operations) |
| `db` | `127.0.0.1:5432` | PostgreSQL 18, with data in the `pgdata` volume |
| `migrate` | none | Applies the migrations and exits |

The ports come from `WEB_PORT`, `API_PORT` and `POSTGRES_PORT`. Compose starts the services in order: `migrate` waits until the database is healthy, the API waits until `migrate` finishes successfully, and the frontend starts once the API is healthy.

**Migrations.** The `migrate` service runs an EF Core migrations bundle that applies the migrations committed in the repository and exits. The API still never migrates the database on startup. The bundle is idempotent: on every later `docker compose up` it applies only the pending migrations, usually none.

Stop the stack with:

```bash
docker compose down
```

> **Warning:** `docker compose down -v` also deletes the `pgdata` volume, which holds the database, including the one used for local development. Use it only when you want to start from an empty database.

After changing code, rebuild the images with `docker compose up --build`.

Known limitations:

- Secrets reach the containers as environment variables, so they are visible with `docker inspect`.
- A `;` in `POSTGRES_PASSWORD` breaks the connection string that compose builds from it.
- The health check has its own limitations; see [Operations](#operations).
- A missing `Jwt__SigningKey` is detected by the application, not by compose: `migrate` fails with `'Jwt:SigningKey' is not configured` and the API does not start.
- `migrate` receives the JWT signing key only to pass the startup validation it shares with the API; it does not use it.
- HTTPS redirection has no effect in the container, which serves plain HTTP; TLS arrives with the deployment (HU-14).
- GSS encryption is disabled in the connection string (`GSS Encryption Mode=Disable`) because the image has no Kerberos library.

### Local database

To run the API with `dotnet run` and the frontend with `pnpm dev`, start only the database, from the repository root:

```bash
docker compose up -d db              # PostgreSQL 18 on 127.0.0.1:${POSTGRES_PORT}; Jwt__SigningKey not needed
dotnet tool restore                  # installs dotnet-ef from dotnet-tools.json
```

`docker compose up -d` without `db` starts the whole stack instead.

The API reads the connection string from `ConnectionStrings:DefaultConnection`. For local development store it with user secrets, outside the repository:

```bash
dotnet user-secrets set "ConnectionStrings:DefaultConnection" \
  "Host=localhost;Port=5432;Database=helpdesk;Username=<user>;Password=<password>" \
  --project backend/src/Helpdesk.Api
```

Use the same port, user and password as in `.env`. In containers and hosting, set the `ConnectionStrings__DefaultConnection` environment variable instead.

### JWT signing key

The API signs access tokens with a secret key of at least 32 random bytes, encoded as base64, and refuses to start without it. Generate one and store it with user secrets.

PowerShell (works in Windows PowerShell 5.1 and PowerShell 7):

```powershell
$bytes = New-Object byte[] 48
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
dotnet user-secrets set "Jwt:SigningKey" ([Convert]::ToBase64String($bytes)) --project backend/src/Helpdesk.Api
```

Bash, with OpenSSL:

```bash
dotnet user-secrets set "Jwt:SigningKey" "$(openssl rand -base64 48)" --project backend/src/Helpdesk.Api
```

In containers and hosting, set the `Jwt__SigningKey` environment variable instead. Issuer, audience and token lifetimes are not secret and live in `appsettings.json` under `Jwt`.

Apply the migrations:

```bash
dotnet ef database update --project backend/src/Helpdesk.Infrastructure --startup-project backend/src/Helpdesk.Api
```

To add a migration after changing the model:

```bash
dotnet ef migrations add <Name> --project backend/src/Helpdesk.Infrastructure --startup-project backend/src/Helpdesk.Api --output-dir Persistence/Migrations
```

Migrations are applied explicitly; the API does not migrate the database on startup. In the full Docker stack the `migrate` service applies them (see [Run the full stack with Docker](#run-the-full-stack-with-docker)).

The migrations seed four categories: `General`, `Technical issue`, `Billing` and `Account`. Categories are listed in name order with PostgreSQL's ICU collation `und-x-icu`, so the server must be built with ICU support; the official PostgreSQL 18 image is, both as `postgres:18.6-trixie` in `docker-compose.yml` and as `postgres:18` in the tests. The list of agents is ordered by name with the same collation.

### Creating accounts

The app has a sign-in page but no sign-up page, so accounts are created through the API. With the full Docker stack, where the API listens on `API_PORT` (8080 by default):

```bash
curl -i -X POST http://127.0.0.1:8080/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name": "Sam Client", "email": "<email>", "password": "<password>"}'
```

With `dotnet run`, use http://localhost:5038 instead. The password must have 8 to 128 characters. The API answers `201` with the new user, who is always a client; [Staff users](#staff-users) explains how to make one an agent or an admin.

### Staff users

Public sign-up only creates clients, and there is no endpoint yet to create agents or admins ([#19](https://github.com/yorkael/Helpdesk/issues/19)). To try assignment, status changes or the audit history locally, register a user through the API (see [Creating accounts](#creating-accounts)) and change its role in the database, with the `POSTGRES_USER` and `POSTGRES_DB` values from `.env`:

```bash
docker compose exec db psql -U <POSTGRES_USER> -d <POSTGRES_DB> -c "UPDATE users SET role = 'Agent' WHERE email = '<email>';"
```

The command works the same whether you started only the database or the full stack. Use `Admin` instead of `Agent` for an admin. Log in again after the change: the role travels in the access token, so tokens issued before it keep the old role.

### Demo data

The `seed-demo` command fills a database with the demo's accounts (Alex Admin, Sam Agent and Sam Client, plus two more that cannot sign in) and 13 tickets with assignments, status changes, comments, internal notes and history. It runs the API's own services, so the data follows the same rules as real use, and it exits without starting the web server.

> **Warning:** it first deletes every ticket, comment, history entry, session and non-demo user of the database it points to. Use it only on a database you can lose.

```bash
Demo__AllowReset=true Demo__Password='<password>' dotnet run --project backend/src/Helpdesk.Api -- seed-demo
```

Or in PowerShell:

```powershell
$env:Demo__AllowReset = "true"
$env:Demo__Password = "<password>"
dotnet run --project backend/src/Helpdesk.Api -- seed-demo
```

- It refuses to run, with exit code `1` and before contacting the database, unless `Demo__AllowReset` is `true` and `Demo__Password` has 8 to 128 characters. The demo password is never logged.
- Categories are kept, and so are the ids of the demo accounts while their name, role and active state are unchanged. An altered demo account is created again.
- Everything runs in one transaction that locks the tables against writes (reads go on) and waits at most 30 seconds for the lock. Exit code `0` means the data was reset, `2` that it failed and nothing was changed.
- Every session ends, so signed-in users are signed out at their next refresh.

**Demo accounts on the sign-in page.** A frontend built with `VITE_DEMO_PASSWORD` set shows a "Demo accounts" panel under the sign-in form, with Alex Admin, Sam Agent and Sam Client. Each "Use ..." button fills in that account's email and the demo password; it does not sign in, and it moves the focus to Sign in. The password is never shown as text, but it is part of the built JavaScript, as any value Vite inlines: it is meant to be public. A build without the variable has no panel and no password (checked by building with and without a random value and searching `dist/`). Set it without surrounding spaces, the same value as `Demo__Password`: the frontend drops surrounding spaces and the backend does not.

- The accounts the panel offers live in `frontend/src/lib/demo/demoAccounts.ts`. A backend test, `DemoAccountsSyncTests`, reads that file and fails, naming the file and the email, if it differs from the accounts that take the demo password in `DemoAccounts.cs`.
- When the browser offers to save the password after signing in with a demo account, it is the public demo password.

### Backend

From the repository root:

```bash
dotnet build backend/Helpdesk.sln
dotnet test backend/Helpdesk.sln
dotnet run --project backend/src/Helpdesk.Api
```

`dotnet test` requires Docker to be running: the persistence and API tests start a disposable PostgreSQL 18 container with Testcontainers. The API tests host the application in memory with their own settings and a random signing key, so they do not need user secrets.

The unit tests (Application and Domain) never touch the database (the Application tests use in-memory fakes), so they do not need Docker. To run only them:

```bash
dotnet test backend/Helpdesk.sln --filter "FullyQualifiedName~Helpdesk.Tests.Application|FullyQualifiedName~Helpdesk.Tests.Domain"
```

A guard test fails if a test in those namespaces uses a database fixture, so the filter stays free of Docker.

With `dotnet run`, the API listens on http://localhost:5038 and fails at startup if the connection string or the JWT settings are missing or invalid. In Development the OpenAPI document is served at http://localhost:5038/openapi/v1.json.

### Frontend

```bash
cd frontend
pnpm install
pnpm dev
```

The app runs on http://localhost:5173. The development server forwards every request under `/api` to http://localhost:5038, where `dotnet run` serves the API, so start the API first (see [Backend](#backend)). The app and the API then share one origin, as they do behind nginx in Docker, and the API needs no CORS.

```bash
pnpm lint    # oxlint, warnings fail
pnpm test    # Vitest with Testing Library on jsdom
pnpm build   # type check and production build
```

In development, http://localhost:5173/dev/gallery shows every UI primitive in its states (statuses, priorities, badges, fields, checkboxes, buttons, loading and empty states). The route exists only in development: the production build leaves the gallery out entirely.

## Session handling

How the frontend keeps a user signed in with the tokens described in [Authentication](#authentication).

- **Where the tokens live.** The access token lives only in memory, inside the session manager: never in React state, the session store or browser storage. The refresh token is saved in `localStorage` under `helpdesk.refreshToken`, so a reload restores the session. If storage is blocked or full, the session still works, but only in that tab's memory.
- **One refresh at a time.** Within a tab, simultaneous refreshes share one request. Across tabs, the refresh runs inside the Web Lock `helpdesk-refresh`: the refresh token is read from storage only once the lock is held, and the new one is saved before the lock is released, so the next tab always presents the current token. A refresh gives up after 15 seconds, so a hung request cannot hold the lock for every tab.
- **Responses are checked.** A `200` from login or refresh without a non-empty `accessToken` and `refreshToken` is rejected before anything is stored. The `/me` response is not validated: a malformed one can only show wrong data on screen, and it touches neither the tokens nor storage.
- **Only a 401 ends the session.** A refresh rejected with `401` signs the user out. A network failure, a timeout, a server error, rate limiting or a malformed answer leaves the session and the saved token as they were; on startup the app then shows "Can't reach the server" with a Retry button. A failed refresh is never repeated on its own. Queries are not retried after a `4xx` other than `408` and `429`, and a `403` never ends the session.
- **How a session ends.** Every end drops the cached data of the previous user. The login page explains why the user is there:

  | Reason | Cause | Notice on the login page | Returns to the requested page after signing in |
  |---|---|---|---|
  | `expired` | The API rejected the refresh token | "Your session expired. Please sign in again." | Yes |
  | `signedOut` | The user pressed Sign out in the header | none | No: whoever signs in next starts from their own landing page |
  | `endedElsewhere` | Another tab removed the saved token: it signed out, its session expired, or storage was cleared | "Your session ended in another tab. Please sign in again." | Yes |

- **Sign out** removes the saved token inside the lock before calling the API, and signs the user out locally even if that call fails. Pressing it twice does nothing the second time. After a sign-out, the browser's Back button leads to a protected address again, which goes through the guard and lands on the login page, still without remembering the page.
- **Other tabs** learn about a removed token from the browser's `storage` event and end their session without touching storage or the API. A token rotation writes a new value and is ignored. A sign-in in another tab is not propagated: the other tabs notice it at their next refresh, when they read the new token from storage.
- **Guards are UX only.** `RequireAuth` and `RequireRole` decide which page to show; the API authorizes every request on its own. A role that may not see a page gets the forbidden page and keeps its session.

Known limitations:

- **Presenting a used refresh token revokes every session of the user.** The API treats a rotated token presented again as stolen, with one exception for a lost answer: for 120 seconds after a rotation (`Jwt:RefreshTokenReuseGraceSeconds`, from 1 to 300), while the new token has not been used, the old one is accepted once more ([#43](https://github.com/yorkael/Helpdesk/issues/43)). The API stores only token hashes, so it cannot send the same new token again: it revokes it, without a replacement, and issues another. In the audit trail, that revoked token looks like a logout. The trade-off: within the window, whoever holds the old token can take the session once, and reuse detection fires only when the holder of the revoked token next refreshes, up to 15 minutes later. Presenting the old token after the window, after the new one was used, or a second time still revokes every session.

  Before the fix, measured against the API in an isolated compose project, 30 attempts per delay between two requests with the same token:

  | Delay between requests | Loser gets 401, winner keeps its session | All sessions revoked |
  |---|---|---|
  | 0 ms | 26 of 30 | 4 of 30 |
  | 5, 20 and 100 ms | 0 of 30 | 30 of 30 |

  After the fix, measured over HTTP against one API instance in an isolated compose project, 30 attempts per delay, each with a new user signed in twice (the second session stands for another device). The gap is the time between the two sends as the client measured it; the table before the fix gives only the intended delays.

  | Delay between requests | Gap measured | 200 + 401 | 200 + 200 | Other session revoked |
  |---|---|---|---|---|
  | 0 ms | 0.04 to 3.48 ms | 30 of 30 | 0 of 30 | 0 of 30 |
  | 5 ms | 5.00 to 5.57 ms | 1 of 30 | 29 of 30 | 0 of 30 |
  | 20 ms | 20.00 to 20.48 ms | 0 of 30 | 30 of 30 | 0 of 30 |
  | 100 ms | 100.00 to 100.36 ms | 0 of 30 | 30 of 30 | 0 of 30 |

  In every attempt exactly one of the refresh tokens returned stayed active: with `200 + 200`, the token of one of the two answers was revoked by the time both had arrived. A retry 67 seconds after a rotation whose answer was thrown away got a `200` and left the other session active; a retry 125 seconds after got a `401` and revoked every session of the user (one attempt each). Not measured: several API instances behind a load balancer, and a real browser with network throttling.

  The single-flight and the lock still keep the tabs from presenting a token twice. Without Web Locks (older browsers, pages not served from a secure context), the fallback serializes refreshes only within a tab, so two tabs can send the same token: the second gets a `401` or a new token, which revokes the first tab's. If the revoked token is the last one saved, the next refresh presents it and revokes every session of the user.
- **A lost or late answer.** If the server rotated the token but its answer never arrived, or the 15-second timeout fired after the server had already answered, the saved token is already used. Pressing Retry within 120 seconds of the rotation presents it again and keeps the session. Later, or if the answer to that retry is lost too, Retry revokes every session of the user.
- **One session per browser.** All tabs share one saved token: signing in as another user in one tab switches the other tabs to that user at their next refresh.
- **Signing in over an existing session** does not sign the previous one out on the server: its refresh token stays valid until it expires, up to 7 days later.
- **The user on screen comes from the access token.** `/me` answers with the token's claims, not with the database, so a change of role or name shows up only after the next refresh, up to 15 minutes later.
- **The access token outlives Sign out.** Sign out revokes the refresh token; the access token is forgotten by the tab but stays valid until it expires, up to 15 minutes later.
- **XSS.** A script injected into the page could read the refresh token from `localStorage`. This risk is accepted for v1. Moving the refresh token to an `httpOnly` cookie is tracked in [#44](https://github.com/yorkael/Helpdesk/issues/44), and a Content Security Policy arrives with the deployment ([#14](https://github.com/yorkael/Helpdesk/issues/14)).
- **The forbidden page.** `/tickets` is for staff and `/tickets/new` is for clients: a user who opens the other role's page gets the forbidden page and keeps the session.
- **No sign-up page.** The app only signs users in. Accounts are created through the API (see [Creating accounts](#creating-accounts)), and staff roles are set in the database (see [Staff users](#staff-users)).

## Ticket list

The first screen of the app, at `/tickets`, for admins and agents. Signing in sends staff there; clients land on the home page.

- **The address is the state.** The page, the filters and the search live in the query string, so a reload, a shared link and Back show the same list. A value the API would reject is dropped, and the address is rewritten to match without a new history entry.
- **Filters.** Everyone can filter by status, priority and category. An admin can also filter by any active agent. An agent only gets "Assigned to me": an address that names another agent is treated as no assignee filter, because the API would answer an empty list. The search is sent with Enter or the Search button, not while typing, and surrounding spaces are trimmed. Every change goes back to the first page. A line such as "Filtered by status Open, assigned to me" names the active filters, next to a Clear filters button.
- **Pages** hold 20 tickets, newest first. The Previous page and Next page links keep the filters, and a page change moves the focus to the results heading.
- **Loading.** The first page shows a skeleton only after 250 ms, so a fast answer never flashes one. On a page or filter change, the previous rows stay on screen, marked busy, until the new ones arrive.
- **The summary** next to the Results heading is a status region. It describes what the list shows now, never the previous result: "Loading tickets…" while a page or filter loads, even with the previous rows still on screen; nothing after a failed load, where the error speaks instead; "0 tickets" when nothing matches; otherwise the rows by position, such as "Showing 21–26 of 26 tickets", or "Showing 1 of 1 ticket" for a single one.
- **Narrow screens.** The table scrolls sideways inside its own frame, and the title column keeps a minimum width, with long words wrapped. The Created column shows from the `sm` breakpoint (640 px) up, Category and Assigned to from `md` (768 px), and Created by from `lg` (1024 px); on narrower screens the creator is on the ticket page.
- **Errors.** A failed list shows "Couldn't load tickets." with a Retry button in place of the rows, as an alert (its title and description, not the button), and the rest of the page keeps working. If the categories or the agents fail to load, their select says so and keeps any id from the address as a "Selected category" or "Selected agent" option. The API lets every signed-in role list tickets, so it never answers `403` here today: the inline permission message is defensive and only covered by tests.
- **Retries.** A query is retried up to three times after a server or network error, with the library's default waits of 1, 2 and 4 seconds. With the API stopped, the proxy answers `502` after about 4 seconds, so the error appears about 23 seconds after the first request.

Verified by hand against the full stack in an isolated compose project, with access tokens shortened to 1 minute:

- The admin, agent and client views, Sign out, and a session ended in another tab.
- A client opening `/tickets`: the forbidden page ("You don't have access to this page"), with the session still open. The browser sent only the refresh and `/me`, and no request for tickets or categories.
- An expired access token: the three queries got `401` and each tab made a single refresh. Every refresh in the browsers' network logs matched one token rotation in the database. With two tabs, the Web Lock serialized the refreshes and the second tab rotated the token the first one had just stored, without any reuse.
- The API stopped: the list showed the inline error with Retry, and the category and agent selects showed their notices. Once the API was back (healthy 10.8 seconds after starting it), the list recovered without a reload.
- The keyboard: the tab order, Enter in the search field and the arrow keys in the Status select. The page structure: the header, the `Main` navigation, the main region, the `h1`, the search form and the `h2`.
- The layout at 375 and 320 px wide, including the header and the status chips.
- On a filter change, the previous rows stayed on screen without a skeleton. The skeleton itself was not captured on screen; both cases are covered by tests.

Known limitations:

- **Clients have no ticket list.** `/tickets` gives a client the forbidden page. Their home page lists their 20 most recent tickets (see [Your tickets](#your-tickets)); an older one can be opened only by its direct address, and clients have no filters or search.
- **A lost refresh answer used to sign the user out everywhere.** With 15 seconds of network throttling, a refresh reached the API and rotated the token, but the browser gave up at its 15-second timeout and kept the old token. The next attempt presented it 67 seconds after the rotation, and the API revoked every session of the user, including two unrelated ones. Since [#43](https://github.com/yorkael/Helpdesk/issues/43), the API accepts that retry within 120 seconds of the rotation; later it still revokes every session (see [Session handling](#session-handling)). The browser case was not repeated after the fix.
- **A filter shows its previous value for a moment.** Right after a filter changes, its control can show the previous value for 1 to 3 animation frames before the new one; the address already holds the new value, and the final value was right every time. Measured in headless Chromium with a temporary diagnostic that is not part of the repository, 20 changes per row, in the second of two runs (the first showed the same pattern, with up to 103 ms for the select on the slowed-down CPU):

  | Control | CPU | Changes that showed the previous value | Longest |
  |---|---|---|---|
  | "Assigned to me" | normal | 20 of 20 | 18 ms |
  | "Assigned to me" | slowed down 4 times | 20 of 20 | 41 ms |
  | Status select | normal | 6 of 20 | 22 ms |
  | Status select | slowed down 4 times | 20 of 20 | 51 ms |

  The filters take their value from the address (`src/pages/TicketFilters.tsx`). The likely cause is that React Router applies each new address inside a React transition, so React restores the control's previous value until the transition commits. That was read in the library's code; it was not confirmed by turning the transition off.

## Ticket detail

One ticket and its comments, at `/tickets/:ticketId`, for every signed-in role. The route sits inside the sign-in guard but outside the staff guard, so a client can open it; the API decides which tickets each user may see.

- **Not found.** The API answers `404` both for a ticket that does not exist and for one the user may not see, so the page shows "Ticket not found" for both and keeps the session. An id that is not a GUID gets the same page without a request to the API.
- **Back link.** A ticket opened from the list links back to it with the same filters and page, kept in the browser's history state rather than in the address. Opened any other way (a direct link, a new tab), the link goes to `/tickets` ("Back to tickets") for staff and to the home page ("Back to home") for a client.
- **The ticket.** The title as the page's heading, then the status, priority, category, creator, assignee ("Unassigned" if none) and creation date, and the description with its line breaks. A failed load other than `404` shows "Couldn't load this ticket." with a Retry button.
- **Comments** come in the API's order, oldest first. An internal note carries an "Internal" badge as well as its own background, so it is not told apart by color alone. A comment's text is always shown as text, never as HTML, with the author's line breaks. The API leaves internal notes out for a client, so the page filters nothing itself. If the comments fail to load, "Couldn't load the comments." comes with its own Retry button, and the rest of the page keeps working.
- **Adding a comment.** The form takes up to 4000 characters. An empty text, or one with only spaces, gets "Write a comment." without a request, and the text is sent without its surrounding spaces. The "Internal note" checkbox is offered only to admins and agents. A closed ticket shows "This ticket is closed, so it takes no more comments." instead of the form. If it closed while a comment was being written, from "Manage ticket" on the same page or by someone else (found out through a `409`), the text stays below that message as "Your unsent comment", read only, so it can be copied. Two quick submits send one request: the form guards the submit itself, not only through the button's busy state.
- **When adding fails**, the text stays in the field, so it can be sent again or fixed. The message depends only on the status:

  | Answer | Message |
  |---|---|
  | `400` on the text | "Write a comment of up to 4000 characters." on the field |
  | Other `400` | "Check the comment and try again." |
  | `403` | "You can't add internal notes." (only a client asking for one, which the form does not offer) |
  | `404` | "This ticket is no longer available to you." |
  | `409` | "This ticket is closed and can't take comments." The ticket is fetched again, so the page shows it closed |
  | Network failure or server error | "Couldn't send your comment. Try again." |

  A `403` or `404` leaves the session as it is. A failed comment is never sent again on its own: the only automatic second attempt is the API client's single retry after a `401` and a token refresh, which the API rejected before saving anything.
- **Accessibility.** One status region under the "Comments" heading speaks for the section: "3 comments" or "No comments yet." on the first load (also when that load comes after a Retry, or from the cache), nothing on later reloads, and "Comment added." after each comment, the second one in a row too. The region empties 5 seconds after it speaks, so it never holds a count that has gone out of date. The visible "No comments yet." follows the comments on screen, so it goes as soon as a reload brings some; it is hidden from screen readers, which get it from the region. Errors are announced as alerts. When the ticket loads, the focus moves to its title; after an empty submit or a `400` on the text, it moves to the field, and after a comment is added, back to the empty field.
- **Fresh data.** The ticket and its comments are fetched again when the user returns to the tab, so a comment someone else added in the meantime shows up without a reload.
- **The Checkbox primitive.** The "Internal note" box and the list's "Assigned to me" use the same `Checkbox` from `src/ui`: a native checkbox with its own drawn look, so it keeps its role, the Space key and focus. In forced-colors mode the native box comes back and the drawn check mark is hidden, so the system colors show the state. The gallery shows it unchecked, checked and with a hint.

Verified by hand against the full stack in an isolated compose project:

- The admin, agent and client views, including that a client sees the same public comments as an admin and none of the internal notes.
- The keyboard, forced-colors mode and 375 and 320 px wide, on the staff view (the one with the "Internal note" box).
- Sign out from the ticket page.
- The session renewing itself after more than 90 seconds idle.
- Two tabs on the same ticket: signing out in one ended the other with its notice, keeping the ticket's address for after signing in.
- The API stopped: the error showed and the text stayed. Once the API was back, one send created exactly one comment.
- A ticket closed by someone else: the `409` message, with the text kept. What follows the `409` changed later: see [Accessibility and layout](#accessibility-and-layout).
- Returning to the tab refreshed the ticket and its comments: a comment added by someone else appeared, and a ticket closed by someone else lost its form.
- The link back to the list, with the same filters and page.
- The browser console showed no errors.

Known limitations:

- **A lost answer can duplicate a comment.** If the API saved a comment but its answer never arrived (the connection dropped), the form shows the network error and keeps the text, and pressing "Add comment" again saves a second copy: requests carry no idempotency key.
- **"No comments yet." is in the region only for 5 seconds.** The visible line is hidden from screen readers and the region empties after 5 seconds, so from then on a screen reader in browse mode finds only the heading "Comments (0)". This follows from the code; it was not checked with a screen reader.

### Ticket actions

A "Manage ticket" section between the description and the comments, where staff assign the ticket and change its status. Only admins and agents get it: a client sees nothing new, and the API answers `403` to a client who tries either change anyway. The page decides who sees the section; the API authorizes each change on its own.

- **Assigning.** An admin picks one of the active agents from an "Assignee" select and presses Assign. The select always starts on "Choose an agent", never on the current assignee, so sending it is a choice; sending it empty gets "Choose an agent." without a request. An agent gets only an "Assign to me" button, and only on a ticket nobody has taken. An agent cannot reassign a ticket, and nobody can unassign one: the API has no way to send an empty assignee.
- **Status.** The "Status" select starts on "Choose a status" and offers only the moves the API allows from the current status (see the table under [Tickets](#tickets)). A ticket with no assignee can only be closed, and the form says "Assign the ticket before starting work on it." Choosing Closed shows "A closed ticket can't be reopened, reassigned or commented on." The table is copied into the frontend so the select offers only moves that can work, but the API stays the authority and answers `409` to any other. A closed ticket shows "This ticket is closed, so it can't be changed." instead of the forms, and takes no more comments.
- **After a change.** The ticket is fetched again, and the list is marked as stale so it is fetched again when it is next shown. Only once the ticket has been reloaded does the section say what changed ("Ticket assigned to Sam Agent.", "Ticket assigned to you.", "Status changed to Resolved."), through its own status region, which is emptied as each change is sent so the same text twice in a row is announced twice. The focus stays on the button, which remains focusable while it is busy. When the control goes away (an agent's "Assign to me" once the ticket is theirs, or the forms once the ticket is closed), the focus moves to the ticket's title. After an empty submit, it moves to the select.
- **When a change fails**, the choice is kept for another try only while it is still one of the moves offered (for an admin assigning, one of the agents listed); otherwise the select returns to "Choose a status" (or "Choose an agent") and nothing is sent. The message, shown as an alert, depends only on the status:

  | Answer | Message | Also |
  |---|---|---|
  | `400` on assigning | "That agent can't take tickets now. Choose another." (an agent taking a ticket: "You can't take tickets now.") | An admin's list of agents is fetched again |
  | `400` on the status | "Check the status and try again." | |
  | `403` | "You can't make this change." | The session stays open |
  | `404` | "This ticket is no longer available to you." | The ticket is fetched again, and the page shows "Ticket not found" |
  | `409` | "This ticket changed since you opened it. Check it and try again." | The ticket is fetched again, with its new status, assignee and options |
  | Network failure or server error | "Couldn't save the change. Try again." | |

- **Saved but not reloaded.** If the API saved the change but the ticket could not be fetched again, the section says "Your change was saved, but the ticket couldn't be reloaded." with a "Reload ticket" button, and announces nothing until a reload succeeds.
- **Sending again.** Two quick submits send one request, and a failed change is never sent again on its own: the only automatic second attempt is the API client's single retry after a `401` and a token refresh, which the API rejected before saving anything. Sending it again by hand is safe: both changes are `PUT` requests, and sending the current assignee or status answers `200` without changing anything or adding to the history. Comments are different (see [Ticket detail](#ticket-detail)).

Verified by hand against the full stack in an isolated compose project:

- An admin assigning a ticket, reassigning it, and moving it through each status step.
- An agent taking an unassigned ticket and moving it through to Closed, and an agent closing an unassigned ticket directly.
- A client opening a ticket: no "Manage ticket" section.
- An agent changing a ticket that had been assigned to another agent in the meantime: the `404`, then the "Ticket not found" page.
- A status changed behind the page: the `409` message, then the ticket with its new status, the select back on "Choose a status" and the new options.
- The API stopped, then the change sent again once it was back: it was saved exactly once.
- A change saved while its reload was blocked on purpose: the "saved" alert and the Reload ticket button.
- The layout at 375 and 320 px wide, forced-colors mode, the keyboard and where the focus lands.
- The browser console showed no errors other than the expected ones: the failed requests while the API was stopped and the request blocked on purpose.

Known limitations:

- **Closing cannot be undone.** Only the hint under the select warns about it; there is no confirmation dialog.
- **A slow confirmation with the API down.** If the API stops right after saving a change, the reload of the ticket goes through the same retries as every query, so the button stays busy for about 23 seconds (the delay measured on the ticket list) before the "saved" alert shows.
- **A copied table of moves.** The allowed status changes are mirrored in the frontend. If the backend's rules change, the select can offer too few moves or moves that fail; the API still answers `409` to those.
- **The concurrency conflict is not tested by hand.** Two changes saved at the same moment cannot be timed by hand, so the `409` from optimistic concurrency is covered by a backend test and by a simulated `409` in the frontend tests only.
- **No self-assignment for admins, and no unassigning.** An admin is not an agent, so they cannot assign a ticket to themselves, and nothing can return a ticket to unassigned.

### History

A "History" section at the end of the ticket page, after the comments, for admins only. The API answers `403` to anyone else, so the page shows the section only to an admin and never asks for the history otherwise. As with "Manage ticket", the page decides who sees the section; the API authorizes each request on its own.

- **The entries** come in the API's order, oldest first, as an ordered list. Each one shows the date and time of the change and one sentence that starts with who made it:

  | Entry | Sentence |
  |---|---|
  | Creation | "Sam Client created the ticket." |
  | Status change | "Alex Admin changed the status from Open to In progress." |
  | First assignment | "Alex Admin assigned the ticket to Sam Agent." |
  | Reassignment | "Alex Admin reassigned the ticket from Sam Agent to Kim Agent." |
  | An assignee the API cannot name | "an unknown user" in place of the name |
  | A field this build does not know | "Alex Admin changed Priority." |

  A status this build does not know is shown as the API sent it.
- **Names are the current ones.** The API looks the names up when the history is read, so an old entry shows the name a user has today.
- **Comments are not part of the history.** The API records only the creation, the assignments and the status changes.
- **After a change.** When an admin assigns the ticket or changes its status in "Manage ticket", the history is fetched again with the ticket, so the new entry appears without a reload. The section has no live region: "Manage ticket" already announces the change. A history that fails to reload does not make a saved change look unconfirmed.
- **Loading and errors.** A skeleton shows only after 250 ms. A failed load shows "Couldn't load the history." as an alert with a Retry button, after the query's retries.

## Creating a ticket

A client creates a ticket at `/tickets/new`, from the "New ticket" link on their home page. Only clients get the link and the page: the route sits behind a client guard, so an admin or agent who opens the address gets the forbidden page, and the API answers `403` to staff who try anyway. The guard is UX only; the API authorizes the request on its own.

- **The fields.** Title (up to 200 characters), Description (up to 4000 characters), Category and Priority. The two text fields show their limit as a hint and stop accepting input there. The categories come from the API; if they fail to load, the select says "Couldn't load the categories." and a Retry button fetches them again. The priorities (Low, Medium, High, Urgent) are a fixed list copied from the backend. The selects start on "Choose a category" and "Choose a priority", so both are deliberate choices.
- **Checked before sending.** Every empty field gets its own error at once ("Enter a title.", "Describe the problem.", "Choose a category.", "Choose a priority.") without a request, and the focus moves to the first field with an error. A title or description with only spaces counts as empty, and both are sent without their surrounding spaces.
- **A category no longer offered.** If the API answers that the chosen category does not exist (it was deleted after the list loaded), the field says so and the categories are fetched again. Once the new list no longer has it, the select goes back to "Choose a category", so the old choice is never sent again.
- **Sending.** Two quick submits send one ticket: the form guards the submit itself, not only through the button's busy state. A failed ticket is never sent again on its own: the only automatic second attempt is the API client's single retry after a `401` and a token refresh, which the API rejected before saving anything.
- **When creating fails**, everything typed stays in the form, and the focus moves to the first field the API refused. The message depends only on the status:

  | Answer | Message | Also |
  |---|---|---|
  | `400` on the title | "Enter a title of up to 200 characters." on the field | |
  | `400` on the description | "Describe the problem in up to 4000 characters." on the field | |
  | `400` on the category | "That category is no longer available. Choose another." on the field | The categories are fetched again |
  | `400` on the priority | "Choose a priority." on the field | |
  | `400` on anything else | "Check the ticket and try again." | |
  | `403` | "You can't create tickets." | The session stays open |
  | Network failure or server error | "Couldn't create the ticket. Try again." | |

  The messages without a field are alerts, emptied before each attempt so the same failure twice is announced twice.
- **After creating**, the app opens the new ticket, and the ticket page moves the focus to its title. That is what says the ticket was created: there is no separate "Ticket created" message, by design. The ticket takes the form's place in the browser's history, so Back goes to the page before the form (the home page, when the form was opened from there) rather than to an empty form. The ticket lists are marked as stale, so the home page fetches them again and shows the new ticket.

### Your tickets

A client's home page lists their tickets under the "New ticket" link: the first page of 20, newest first, as the API sends them. Staff do not get this part; they have the [ticket list](#ticket-list).

- **Each ticket** shows its title, linked to the ticket, and its status. A status this build does not know is shown as the API sent it.
- **"Showing 20 of 29 tickets"** above the list, or "Showing 1 of 1 ticket" for a single one, is plain text, not a live region: the list changes only when the page loads.
- **Loading, empty and errors.** After 250 ms, a skeleton shows with the plain text "Loading your tickets…", outside any live region. With no tickets, the page says "You have no tickets yet." A failed load shows "Couldn't load your tickets." with a Retry button in place of the list, as an alert, after the query's retries.
- **One query for both lists.** The home page uses the ticket list's own query, with the list's first page and no filters, so both share one request and one cache entry. Marking the ticket lists as stale, after a new ticket or a staff change, reaches both.

Verified by hand against the full stack in an isolated compose project, for this section, [Your tickets](#your-tickets) and [History](#history):

- A new client's home page: the empty state.
- Creating a ticket with the local errors.
- The API stopped while creating a ticket: the error, with the text kept. Once the API was back, one send created exactly one ticket.
- Back after creating a ticket went to the home page.
- A client with 29 tickets: "Showing 20 of 29 tickets", newest first.
- The home page's list error with Retry, with its request blocked on purpose.
- An admin's history, with its sentences.
- The history fetched again after assigning, changing the status and reassigning.
- The history's error with Retry.
- Staff opening `/tickets/new`: the forbidden page.
- An agent and a client opening a ticket: no History section.
- The layout at 375 and 320 px wide, forced-colors mode and the keyboard.
- The browser console showed no unexpected errors.

Known limitations:

- **A lost answer can duplicate a ticket.** If the API saved a ticket but its answer never arrived, the form shows the network error and keeps the text, and pressing "Create ticket" again creates a second ticket: requests carry no idempotency key.
- **Staff cannot create tickets for a client.** The API lets only clients create tickets, so an admin or agent cannot open one on a customer's behalf.
- **Copied priorities.** The four priorities are mirrored from the backend. If they change there, the form can offer a priority the API refuses or miss a new one.
- **The history does not update live.** A change made by someone else shows up when the user returns to the tab or reloads the page.
- **Current names, no comments.** The history shows each user's name as it is today, not as it was at the time of the change, and it leaves comments out.
- **Leaving the form loses it.** What was typed in the form is not kept when the user leaves the page.
- **Only the 20 most recent tickets on the home page.** A client cannot reach older tickets from home: there is no pagination, filter or search for clients.

## Accessibility and layout

What applies across the pages, on top of what each section above describes.

- **Page titles.** Each route names itself in the browser tab as "page - Helpdesk": "Sign in", "Home", "Tickets", "New ticket", "Ticket" and "Page not found". The ticket page's title is fixed; it does not carry the ticket's own title. The favicon is a ticket on the primary color.
- **Focus after navigating.** When the path changes, the focus moves to the new page's `h1`, or to the main region when the page has none, so the next Tab starts on the new page. It stays where it is on the first page, when only the query changes (the ticket list's filters and pages), and when the page has already moved it to its own heading, as the ticket page does. An element that only takes the focus from a script, such as those headings, shows no focus ring.
- **Before the app loads.** Until the script runs, the page shows "Loading Helpdesk…", styled with classes from the app's stylesheet, which the app's first render replaces. `index.html` has no style attributes, style blocks, inline scripts or inline event handlers, so a Content Security Policy needs no `'unsafe-inline'`; `src/indexHtml.test.ts` checks each of the four. Measured against the earlier inline style, in a production build with JavaScript off, at 1280x800 and 375x667: the same computed styles and box, and screenshots identical to the pixel. In development the stylesheet arrives with the script, so the text shows unstyled for a moment. While a saved session is restored, the page shows nothing for the first 250 ms, then "Restoring your session…" with a skeleton.
- **Loading text.** The session restore and "Your tickets" show their loading text as plain text, outside any live region. The other loading states (the ticket, its comments and its history) keep their text inside a status region that appears with the text already in it. The ticket list says it is loading in its summary.
- **Dates** are written in English (en-US), the interface's language, in the browser's time zone, whatever language the browser uses.
- **Touch and small screens.** Below the `sm` breakpoint (640 px), the classes make buttons, inputs, selects and the home page's "New ticket" link 44 px tall instead of 40 px, and give inputs, selects and text areas 16 px text instead of 14 px, the size below which iOS Safari zooms into a focused field. The "New ticket" link was measured in the browser's developer tools: 44 px tall at 375 px wide and 40 px at 700 px. The other heights and the text sizes come from the classes; they were not measured on screen.

### Motion

- **Buttons** scale down to 97% while pressed with a pointer, over 140 ms, and only when the system allows motion. Keyboard activation is not animated.
- **Skeletons** pulse, and stand still when the system asks for reduced motion.
- **A safety net.** Under reduced motion, a global rule switches off every CSS animation and smooth scrolling, including any a component does not stop itself. It does not touch transitions: the button's press already runs only when motion is allowed.

Nothing else moves: hover colors change at once, and there are no animated popovers or dialogs.

Verified by hand against the full stack in an isolated compose project:

- A comment being written when someone else closed the ticket: the `409` message, then the ticket fetched again and shown closed, with the text kept below as "Your unsent comment", read only.
- A ticket closed from "Manage ticket" with a comment written: the same read-only text.
- "No comments yet." going away when a return to the tab brought a comment added by someone else.
- The ticket list: "Loading tickets…" in the summary while a page loaded under network throttling, the error with Retry with its request blocked on purpose, a filter with no results, and a search with a single result, in the singular.
- The home page: a client with no tickets, a client with more than 20 ("Showing 20 of N tickets") and a client with one ("Showing 1 of 1 ticket").
- The ticket list, the new ticket form and the ticket page at 375 and 320 px wide: nothing ran off the screen. The checkbox in forced-colors mode.
- A slow network: "Loading Helpdesk…" before the script, then "Restoring your session…", then the page, on a reload with a saved session. That the text waits 250 ms is pinned by tests, not timed by hand.
- The tab title of each page and the favicon. The focus on the page's `h1` after navigating, the filters keeping the focus, and the focus on the ticket's title after creating one.
- A browser set to Spanish: the dates in English, at local time.
- The browser console showed no unexpected errors. The `401` responses in it were expected: that compose project gives the access token a short lifetime, so the app renewed it and repeated the request.

Checked from the command line, outside compose: the image built from `frontend/Dockerfile` alone runs as a non-root user, listens on port 8080 and answers both `/` and a deep link such as `/tickets/x` with the app.

Known limitations:

- **No screen reader was used.** What a screen reader says for the live regions, the alerts and the moved focus is described from the code, not measured. That includes whether the `409` alert of a comment is read in full while the form gives way to the closed message (`src/pages/TicketComments.tsx`), and how the status regions that appear with their loading text already in them are read (`src/ui/Skeleton.tsx`).
- **The tab title of a page the user may not open.** The title comes from the route, not from what its guard shows, so a client who opens `/tickets` gets "Tickets - Helpdesk" above the forbidden page (`src/app/router.ts`, `src/app/pageTitle.ts`).
- **One title for every ticket.** Every ticket page is "Ticket - Helpdesk", so several open tickets cannot be told apart by their tabs (`src/app/router.ts`).
- **A blank moment during a session restore.** The app's first render replaces "Loading Helpdesk…", and the restore shows nothing for its first 250 ms, so the page can stay empty for up to that long (`src/app/session/SessionGate.tsx`). This follows from the code; it was not timed by hand.
- **The iOS zoom was not tried.** The 16 px text is meant to stop iOS Safari zooming into a focused field; no iOS device was used to check it.
- **Only one height was measured.** The 44 px of the buttons, inputs and selects come from their classes (`src/ui/Button.tsx`, `src/ui/Field.tsx`) and were not measured on screen. The "New ticket" link is the one height measured on screen.

## End-to-end tests

Browser tests of the whole stack, written with [Playwright](https://playwright.dev/) in `e2e/`, which has its own `package.json` and lockfile. They run only on a developer's machine: the CI workflow does not run them. Docker must be running. From the repository root, in Windows PowerShell:

```powershell
powershell -NoProfile -File e2e/run.ps1               # every test file
powershell -NoProfile -File e2e/run.ps1 -Spec auth    # only the files whose name contains "auth"
powershell -NoProfile -File e2e/run.ps1 -SkipRefresh  # every test file but session-refresh.spec.ts
```

- **A throwaway stack.** Each run starts the full Docker Compose stack as its own project, `helpdesk-e2e`, with no published ports, a new database and new random secrets. The script checks the project's name before it creates or removes anything, waits up to 60 seconds for `/health` and the app, and when the run ends, pass or fail, removes the project's containers, volumes and the images it built. It also cleans up after a run that was interrupted.
- **A second stack for the session refresh.** `session-refresh.spec.ts` runs after the first stack is removed, on a stack of its own where only the API gives out access tokens that last 1 minute (`e2e/docker-compose.e2e-refresh.yml`), so every other test keeps the usual lifetime. It waits until the API stops accepting the token, about 90 seconds after signing in, so `-SkipRefresh` leaves it out for a quicker run.
- **The tests run in a container** on the compose network, from the official Playwright image for the same Playwright version, and reach the app and the API through nginx, as a browser does. The test sources are mounted read only. The container installs the pnpm version named in `e2e/package.json`, installs with the lockfile and type checks before running.
- **Node.js 26.14.0.** That is the version the Playwright image comes with. The frontend is built with Node.js 24.21.0 (`frontend/.nvmrc`), in its own image; the end-to-end tests only drive a browser and call the API, so they never build the frontend with Node.js 26.
- **Accounts and data.** Each run registers its own accounts through the API (two clients, two agents and an admin) and promotes the staff ones in the database. Each test that needs tickets makes its own through the API, with a token unique to the run in their titles, so a search or a filter finds only that test's tickets and no test relies on another test's data. No account, password or id is stored in the repository.
- **Chromium runs without its sandbox.** Docker's default seccomp profile blocks the user namespaces Chromium's sandbox needs, so the browser cannot start with it. That is acceptable only because the browser loads nothing but this app: every browser context aborts any request to another origin and fails the test that made it (`e2e/src/test.ts`, checked by `origin-guard.spec.ts`), and the container runs as a non-root user, publishes no port and gets no added capabilities.
- **Reports and traces** go to a temporary folder outside the repository, which is deleted when every test passes and kept when one fails. A trace can record what was typed, the run's password included, so traces are not shared, even though the accounts disappear with the run's database.

| File | What it checks |
|---|---|
| `auth.spec.ts` | Each role's landing page, a reload, signing out, a page asked for before signing in, and signing out in another tab |
| `forbidden.spec.ts` | The forbidden page for a client on the ticket list and for staff on the new ticket form, and a client who cannot reach another client's ticket |
| `create-ticket.spec.ts` | The form's local errors and focus, the new ticket's page with its title focused, and Back to the home page that lists it |
| `ticket-list.spec.ts` | A search across two pages kept in the address, a status filter named and cleared, a single result in the singular, and an agent's "Assigned to me" |
| `comments.spec.ts` | An empty comment, a client's comment, an agent's internal note, and a client who never sees internal notes |
| `agent-actions.spec.ts` | An agent taking a ticket and moving it to In progress and Resolved; no history for a client or an agent |
| `admin-actions.spec.ts` | An admin assigning, reassigning and closing a ticket, with each step in the history |
| `closed-race.spec.ts` | A comment sent after someone else closed the ticket: the `409`, and its text kept below, read only |
| `origin-guard.spec.ts` | That the browser can reach the app and no other origin |
| `session-refresh.spec.ts` | A page opened after the access token expired, from the requests themselves: one `401`, exactly one refresh, and the same request sent again with a new token and answered `200` |

Not covered:

- Browsers other than Chromium, narrow screens, forced-colors mode, the keyboard order, and screen readers.
- The network or the API failing, slow answers and retries.
- Refreshes from several tabs at once, a refresh that fails, and the refresh token race of [#43](https://github.com/yorkael/Helpdesk/issues/43).
- The `409` and `404` races of "Manage ticket", and the "saved but not reloaded" case.
- The moment a filter shows its previous value (see [Ticket list](#ticket-list)): the tests wait for the final value.

## Continuous integration

The [CI workflow](.github/workflows/ci.yml) runs on every pull request to `main` and every push to `main`, and can also be started by hand from the Actions tab. It has three jobs, which run in parallel on `ubuntu-24.04`:

| Job | Steps |
|---|---|
| `backend` | `dotnet restore`, `dotnet build` in Release, `dotnet test` (including the Testcontainers tests, on the runner's Docker) |
| `frontend` | `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm test` (Vitest), `pnpm build` |
| `stack` | `docker compose up --build --wait` with new random secrets, then checks of the API and the web server, then `docker compose down --volumes` |

`backend` and `frontend` are required status checks in the ruleset that protects `main`, so a pull request cannot be merged until both pass. **Do not rename these jobs:** the ruleset matches checks by name, and after a rename every pull request waits for a check that never reports. A rename has to change the ruleset at the same time. `stack` is not a required check, so a failure there does not block a merge.

- **The `stack` job** writes an env file with a new database password and JWT signing key, both masked in the log, to the runner's temporary folder. It builds and starts the whole Docker Compose stack and waits until `db`, `api` and `web` are healthy or running and `migrate` has exited with 0. Then it checks that the API's `/health` answers `Healthy`, that the web server answers both `/` and a deep link, `/tickets/x`, with the app's page (retrying while nginx starts), and that the `web` container does not run as root. If a step fails, it prints the stack's logs; it always removes the stack and its volumes at the end. It does not run the [end-to-end tests](#end-to-end-tests).
- **Versions** come from the repository, not from the workflow: the .NET SDK from `global.json`, Node.js from `frontend/.nvmrc` and pnpm from the `packageManager` field in `frontend/package.json`. `frontend/.nvmrc` and `frontend/Dockerfile` both name the Node.js version, so update them together.
- **No secrets:** the workflow only has read access to the repository. The API tests generate their own signing key, and the `stack` job its own database password and signing key. Third-party actions are pinned to a commit SHA.
- **Test results:** when the `backend` job fails, its TRX test results are uploaded as the `test-results` artifact of the run and kept for 7 days.

To reproduce the `backend` and `frontend` jobs locally, from the repository root (Docker must be running for the backend tests):

```bash
dotnet restore backend/Helpdesk.sln
dotnet build backend/Helpdesk.sln --no-restore --configuration Release
dotnet test backend/Helpdesk.sln --no-build --configuration Release

cd frontend
pnpm install --frozen-lockfile
pnpm lint
pnpm test
pnpm build
```

To check the workflow file before pushing, run [actionlint](https://github.com/rhysd/actionlint) from the repository root:

```bash
docker run --rm -v "$(pwd):/repo" -w /repo rhysd/actionlint:1.7.12
```

## API

| Method | Route | Access | Result |
|---|---|---|---|
| `POST` | `/api/auth/register` | anonymous | `201` with the new user; public sign-up always creates a `Client`. `404` when sign-up is turned off (see [Limits and caching](#limits-and-caching)) |
| `POST` | `/api/auth/login` | anonymous | `200` with an access token and a refresh token |
| `POST` | `/api/auth/refresh` | anonymous | `200` with a new token pair; the refresh token used is revoked. A token rotated less than 120 seconds earlier is accepted once more while its successor is unused (see [Authentication](#authentication)) |
| `POST` | `/api/auth/logout` | anonymous | `204`, also for unknown or already revoked tokens |
| `GET` | `/api/auth/me` | authenticated | `200` with the caller as described by the access token |
| `POST` | `/api/tickets` | `ClientOnly` | `201` with the new ticket, created as `Open` |
| `GET` | `/api/tickets` | authenticated | `200` with a page of the tickets the caller may see |
| `GET` | `/api/tickets/{id}` | authenticated | `200` with the ticket, its description and the category, creator and assignee names; `404` if the caller may not see it |
| `PUT` | `/api/tickets/{id}/assignee` | `StaffOnly` | `200` with the ticket assigned to an active agent |
| `PUT` | `/api/tickets/{id}/status` | `StaffOnly` | `200` with the ticket in its new status |
| `POST` | `/api/tickets/{id}/comments` | authenticated | `201` with the new comment |
| `GET` | `/api/tickets/{id}/comments` | authenticated | `200` with the ticket's comments, oldest first |
| `GET` | `/api/tickets/{id}/history` | `AdminOnly` | `200` with the ticket's audit history, oldest first |
| `GET` | `/api/categories` | authenticated | `200` with every category, ordered by name |
| `GET` | `/api/agents` | `AdminOnly` | `200` with the active agents (id and name), ordered by name |

### Tickets

- **Visibility** depends on the caller's role, read from the access token: admins see every ticket, agents see tickets assigned to them or unassigned, and clients see the tickets they created. A ticket outside the caller's scope answers `404`, like one that does not exist.
- **Listing** accepts `page`, `pageSize` (default 20, maximum 100), `status`, `priority`, `assignedToId`, `categoryId` and `search`, a case-insensitive match on the title or description. Results are newest first, and the response includes `totalCount`.
- **Priorities** are `Low`, `Medium`, `High` and `Urgent`. The creator comes from the access token; a client cannot set the assignee or the status.
- **Assignment:** an agent can only assign a ticket to themselves; an admin can assign or reassign any ticket. A closed ticket cannot be assigned. An admin can list the candidate agents with `GET /api/agents`.
- **Status changes** follow this table; any other move answers `409`, and sending the current status changes nothing. `InProgress`, `WaitingOnCustomer` and `Resolved` require an assignee.

  | From | Allowed targets |
  |---|---|
  | `Open` | `InProgress`, `Closed` |
  | `InProgress` | `WaitingOnCustomer`, `Resolved` |
  | `WaitingOnCustomer` | `InProgress`, `Resolved` |
  | `Resolved` | `InProgress`, `Closed` |
  | `Closed` | none |

- **Comments** can be public or internal. Only admins and agents can write or read internal comments; clients get public ones only. A closed ticket receives no comments.
- **Audit history** records the ticket's creation, assignment and status changes with the user and time of each change. Comments are not audited.
- **Concurrent changes** to the same ticket are detected with optimistic concurrency; the losing request answers `409`.

### Limits and caching

- **Write limit.** The four endpoints that change tickets (`POST /api/tickets`, `PUT /api/tickets/{id}/assignee`, `PUT /api/tickets/{id}/status` and `POST /api/tickets/{id}/comments`) are limited per signed-in user, by the `sub` of the access token, with a token bucket: a burst of 20 writes, then 10 more per minute (`RateLimiting:Writes:TokenLimit`, `TokensPerPeriod` and `ReplenishmentPeriodSeconds`, each at least 1, or the API does not start). Over the limit the API answers `429` in `application/problem+json`, with a `Retry-After` header in seconds: the time one write takes to come back, 6 seconds by default. Tokens come back gradually, one every period divided by `TokensPerPeriod`, not all at the end of each period; measured against the API, a write was accepted again about 5 seconds after the first `429`, and only one before the next `429`. Every write that reaches the limiter counts, including those that then answer `400` or `409`; a `401` or `403` is answered before the limiter and counts for nothing.
- **Sign-up switch.** `Auth:PublicRegistrationEnabled` (default `true`) turns public sign-up off. `POST /api/auth/register` then answers `404` in `application/problem+json` whatever the body, even a malformed one, which with sign-up on answers `400`. Signing in is not affected. A value that is not a boolean, an empty one included, stops the API at startup.
- **No caching.** Every response under `/api`, errors included, carries `Cache-Control: no-store`, so neither a browser nor a CDN in front of the API stores it. `/health` and other paths are left as they are.

Known limitations:

- The write limit lives in the memory of each API process: several instances would each count on their own, and a restart starts the counters again.
- It covers only those four endpoints. Sign-up, sign-in, refresh and sign-out are anonymous and still have no limit ([#20](https://github.com/yorkael/Helpdesk/issues/20)).
- The frontend shows its usual "Try again" message for a `429` on a write, without the waiting time from `Retry-After`.

### Authentication

- **Passwords** are hashed with PBKDF2-HMAC-SHA512, 210,000 iterations and a random salt (ASP.NET Core Identity's `PasswordHasher`). Older hashes are upgraded on the next successful login.
- **Access tokens** are JWTs signed with HS256 that expire after 15 minutes. They carry `sub`, `email`, `name`, `role` and `jti`.
- **Refresh tokens** are 256-bit random values that expire after 7 days. Only their SHA-256 hash is stored. Each refresh rotates the token; presenting an already rotated token revokes every active session of that user. The exception covers a client that lost the answer: for 120 seconds after a rotation (`Jwt:RefreshTokenReuseGraceSeconds`, from 1 to 300), while the new token is unused, the old one is accepted once more. The API revokes the unused token without a replacement, so in the audit trail it looks like a logout, and issues a new one (see [Session handling](#session-handling)).
- **Authorization** uses the policies `AdminOnly`, `StaffOnly` (Admin and Agent) and `ClientOnly`. Endpoints require an authenticated user unless they opt out explicitly.
- **Errors** use `application/problem+json`. Login answers the same `401` for an unknown email, a wrong password and an inactive account.

Known limitations:

- An access token that was already issued stays valid until it expires, for up to 15 minutes, even after the user is deactivated or their role changes. Access tokens are not checked against the database on each request; the short lifetime bounds this window, and refreshing is rejected immediately for inactive users.
- There is no rate limiting or lockout on the authentication endpoints yet ([#20](https://github.com/yorkael/Helpdesk/issues/20)); only writes to tickets are limited (see [Limits and caching](#limits-and-caching)).
- There is no endpoint to create agents or admins yet ([#19](https://github.com/yorkael/Helpdesk/issues/19)); see [Staff users](#staff-users).

### Operations

| Method | Route | Access | Result |
|---|---|---|---|
| `GET` | `/health` | anonymous | `200` with `Healthy` when PostgreSQL accepts a connection, `503` with `Unhealthy` otherwise, as plain text |

- The check only opens a connection to PostgreSQL, with a 3-second limit that covers the TCP connection, the startup handshake and authentication. It does not check the schema or pending migrations.
- The body is only the overall status. The reason for a failure goes to the API log, never to the caller.
- In the Docker stack, the `api` container uses it as its healthcheck: every 10 seconds, unhealthy after 3 failed probes, with a 30-second start period. The `web` service starts only once `api` is healthy.

```bash
curl -i http://127.0.0.1:8080/health   # full Docker stack
curl -i http://localhost:5038/health   # dotnet run
```

Known limitations, measured with Docker Desktop:

- While the database is down, every check logs an error with its stack trace: about 14 lines when the database does not answer and about 19 when its container is stopped. At one probe every 10 seconds that is roughly 121,000 to 166,000 lines a day. While the database is healthy, the checks log nothing.
- When the `db` container is stopped, its name no longer resolves, and the failed DNS lookup, which the 3-second limit does not cover, makes `/health` take about 8 seconds. The container probe gives up after 4 seconds and the API is marked unhealthy after about 33 seconds.
- `/health` is only served on the API port. On the frontend port (http://127.0.0.1:8081/health) nginx answers `200` with `index.html`, its single-page app fallback, because it proxies only `/api/`.
- If the API is unhealthy when compose has to start `web` (for example, because it cannot reach the database), `docker compose up` stops with `dependency failed to start: container ... is unhealthy` and `web` is created but not started, although nginx could serve the static files on its own.
- Docker only reports the API as unhealthy; it does not restart it (`restart: unless-stopped` acts only when the process exits). The API recovers on its own when the database returns.
- The endpoint is anonymous and has no rate limiting ([#20](https://github.com/yorkael/Helpdesk/issues/20)).

## Roadmap

- Specification, architecture and backlog: [docs/Helpdesk_Especificacion_y_Plan.pdf](docs/Helpdesk_Especificacion_y_Plan.pdf) (in Spanish)
- Progress by sprint: [GitHub Project](https://github.com/users/yorkael/projects/1)
- Sprint 3: containerized stack with Docker Compose (done, [#11](https://github.com/yorkael/Helpdesk/issues/11)) and its health check (done, [#34](https://github.com/yorkael/Helpdesk/issues/34)), CI with GitHub Actions (done, [#12](https://github.com/yorkael/Helpdesk/issues/12)) and the React UI (done, [#13](https://github.com/yorkael/Helpdesk/issues/13)); the fix for concurrent refreshes ([#43](https://github.com/yorkael/Helpdesk/issues/43)) and deployment ([#14](https://github.com/yorkael/Helpdesk/issues/14)) are pending.

## License

[MIT](LICENSE)

### Fonts

The frontend bundles two typefaces, installed from [Fontsource](https://fontsource.org/) and served by the app itself:

- [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), copyright 2022 The Bricolage Grotesque Project Authors, for headings.
- [Figtree](https://github.com/erikdkennedy/figtree), copyright 2022 The Figtree Project Authors, for body text.

Both are licensed under the [SIL Open Font License 1.1](https://openfontlicense.org/), not under the project's MIT license.
