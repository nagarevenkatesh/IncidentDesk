# IncidentDesk

**A role-aware incident management workspace for reporting, assigning, tracking, and resolving IT incidents.** Built as a full-stack MERN assessment project for the Frigga Cloud Software Developer Intern assessment.

## The problem

IT support teams need a reliable way to capture incidents, make ownership clear, track work through resolution, and retain an auditable history. Email and informal chat can scatter updates, obscure assignment, and make response targets difficult to monitor.

## The solution

IncidentDesk gives reporters, technicians, and administrators a shared incident workflow. The React workspace uses a versioned Express API backed by MongoDB. The API enforces identity, ownership, assignment, lifecycle, and role rules; the UI presents the records and actions available to each signed-in user.

## Features

- Cookie-based registration, login, logout, session restoration, CSRF protection, and password changes.
- Reporter, technician, and administrator roles enforced by the backend.
- Incident creation, scoped search and filtering, pagination, assignment, status transitions, and optimistic concurrency.
- Public discussion comments and staff-only internal notes, with incident-scoped access.
- Chronological incident activity history.
- Role-scoped MongoDB dashboard aggregates, trends, distributions, workload, and recent work.
- SLA deadlines, status and outcome tracking, dashboard/list filters, and a local in-process monitor.
- Persistent in-app notifications with ownership checks and deduplication for monitor events.
- Authorized CSV export with formula-injection protection and a 5,000-row maximum.
- Administrator user management and an explicit initial-admin provisioning command.
- Profile/password settings and locally persisted light, dark, or system appearance preference.
- Responsive pages with loading, empty, and error states.

## Roles and access

| Role | Access |
| --- | --- |
| **Reporter** | Create incidents; view and update permitted fields on their own incidents before assignment; access public comments and their own dashboard data. |
| **Technician** | View incidents assigned to them and incidents they reported; work on and resolve assigned incidents; use internal notes while currently assigned. |
| **Administrator** | View incidents across the organization; assign technicians; manage permitted lifecycle actions and users; view administrative workload and internal notes. |

Public registration always creates a Reporter. Administrators provision the initial admin account explicitly and can manage roles through the protected user-management API. Frontend route guards support navigation; backend authorization is authoritative.

## Incident lifecycle

```text
Reported → Assigned → In progress → Resolved → Closed
```

Assignment is administrator-only and requires an active technician. Technicians can start and resolve their assigned work. Resolution requires notes; only administrators can close a resolved incident. Closed incidents are read-only. Updates use an incident version to reject stale writes with HTTP 409. Reassignment does not grant a former assignee continuing access unless that user is also the reporter.

## SLA policy

Targets use elapsed calendar hours and UTC timestamps. Deadlines are calculated from incident creation; assignment and status changes do not reset the clock. An eligible active incident recalculates its target after a priority change using its original creation time. Historical outcomes are based on `resolvedAt` and are not rewritten by closing an incident.

| Priority | Resolution target |
| --- | ---: |
| Critical | 4 hours |
| High | 24 hours |
| Medium | 48 hours |
| Low | 72 hours |

Active states are reported, assigned, and in progress. An active incident becomes at risk when at most 25% of its target remains, and breached after its deadline. Completed outcomes are met or missed. The monitor runs in-process while the backend is running; it is not an external scheduler.

## Technology stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, React Router, Axios, Lucide React.
- **Backend:** Node.js, Express 5, Mongoose, Zod, Helmet, CORS, Morgan.
- **Security:** bcrypt, short-lived JWT HTTP-only cookies, signed double-submit CSRF, and authentication rate limiting.
- **Data:** MongoDB and Mongoose models/aggregations.
- **Quality:** ESLint, Node.js built-in test runner, and Supertest.

## Architecture

```mermaid
flowchart LR
  Browser[React and Vite workspace] -->|Axios, credentials, CSRF| API[Express REST API]
  API --> Security[Authentication, validation, authorization]
  Security --> Services[Controllers and domain services]
  Services --> Models[Mongoose models and aggregations]
  Models --> Mongo[(MongoDB)]
  Services --> Events[Activity, comments, SLA and notifications]
  Events --> Mongo
  API --> Health[Liveness and database readiness]
```

The client and API are npm workspaces in one repository. Express app construction is separate from server startup. Routes delegate to controllers and services; MongoDB visibility scopes and validation are applied server-side. Liveness does not depend on MongoDB, while readiness reports database connectivity. See [Architecture](docs/ARCHITECTURE.md) for data relationships, API contracts, consistency decisions, and security details.

## Repository structure

```text
client/                 React/Vite application
  src/                  layouts, pages, features, services, context, components
server/                 Express/Mongoose application
  src/                  config, routes, controllers, services, middleware, models
  scripts/              explicit administrator provisioning CLI
  tests/                unit and MongoDB integration tests
docs/                   architecture, testing, browser and Code0 activity records
package.json            npm workspace commands
package-lock.json       single workspace lockfile
```

## Prerequisites

- Node.js 20.19+ or 22.12+ (a supported Node LTS release is recommended).
- npm 10+.
- Local MongoDB for database-backed features and integration tests.

## Install and configure

From the repository root in PowerShell:

```powershell
npm.cmd install
if (!(Test-Path 'server/.env')) { Copy-Item 'server/.env.example' 'server/.env' }
if (!(Test-Path 'client/.env')) { Copy-Item 'client/.env.example' 'client/.env' }
```

Set distinct, cryptographically random `JWT_SECRET` and `CSRF_SECRET` values in `server/.env`. Do not reuse a secret or commit local `.env` files. The server example defaults to API port 5000, MongoDB at `127.0.0.1:27017`, and database `incidentdesk`; tests use a separate `incidentdesk_test` base. The client example points to `http://localhost:5000/api/v1`.

| Variable | Purpose | Local example |
| --- | --- | --- |
| `NODE_ENV` | Runtime mode | `development` |
| `PORT` | Express HTTP port | `5000` |
| `CLIENT_ORIGIN` | Explicit browser origin accepted by credentialed CORS | `http://localhost:5173` |
| `MONGODB_URI` | Application database connection | `mongodb://127.0.0.1:27017/incidentdesk` |
| `MONGODB_TEST_URI` | Base URI for isolated integration-test databases | `mongodb://127.0.0.1:27017/incidentdesk_test` |
| `JWT_SECRET`, `CSRF_SECRET` | Independent authentication and CSRF signing secrets | Generate locally; examples are blank |
| `JWT_EXPIRES_IN` | Session token lifetime | `15m` |
| `BCRYPT_ROUNDS` | Password hashing work factor | `12` |
| `VITE_API_BASE_URL` | Client API base URL | `http://localhost:5000/api/v1` |

## Local MongoDB

Use an installed MongoDB Community Server. If it is registered as a Windows service, check and start it from an elevated PowerShell session when needed:

```powershell
Get-Service MongoDB
Start-Service MongoDB
```

Alternatively, start the installed `mongod` with a writable local data directory. Do not point tests at the application database. Integration tests generate validated, isolated `_test` database namespaces per suite and execution and clean only their own fixture records. They do not drop databases; generated test databases and indexes can accumulate.

## Provision the initial administrator

Provisioning is explicit; server startup never creates an administrator. The command prompts for a password without echoing it and refuses to replace an existing account:

```powershell
npm.cmd run provision:admin --workspace server -- --name "Full Name" --email "admin@example.com"
```

## Run the application

```powershell
npm.cmd run dev          # API and client
npm.cmd run dev:server   # API on port 5000
npm.cmd run dev:client   # Vite on port 5173
npm.cmd start            # API server
npm.cmd run build
npm.cmd run lint
npm.cmd test
```

Check liveness at `GET http://localhost:5000/api/v1/health` and database readiness at `GET http://localhost:5000/api/v1/ready`.

## API overview

All application routes are under `/api/v1`.

| Area | Endpoints |
| --- | --- |
| Health | `GET /health`, `GET /ready` |
| Authentication and account | `/auth` (register, login, logout, current session, CSRF, profile and password) |
| Incidents | `GET/POST /incidents`, `GET /incidents/:id`, `PATCH /incidents/:id`, `PATCH /incidents/:id/assign`, `PATCH /incidents/:id/status` |
| Incident collaboration | `GET/POST /incidents/:id/comments`, `GET /incidents/:id/activity` |
| Export | `GET /incidents/export` (authorized, filtered CSV) |
| Dashboard | `GET /dashboard` (role-scoped summary and analytics) |
| Users | `/users` (admin user management and active technician selection) |
| Notifications | `/notifications` (owned list, unread count, mark read, mark all read) |

Request schemas reject invalid input; list and export queries are bounded. See [API route definitions](server/src/app.js) and [Architecture](docs/ARCHITECTURE.md) for details.

## Security and data integrity

- Passwords are bcrypt-hashed and hashes are excluded from ordinary user serialization.
- Session JWTs use HTTP-only cookies with production Secure settings, issuer/audience checks, and expiry.
- State-changing requests require a session-bound, signed CSRF token; credentialed CORS uses configured explicit origins.
- Active-account and role checks run on the backend. Incident reads and mutations apply ownership/assignment scopes.
- Zod validation, bounded request bodies, Helmet, rate limiting, centralized sanitized errors, and safe CSV cell handling are in place.
- Incident writes use optimistic concurrency. Notification and activity records are separate writes from incident changes; standalone MongoDB transaction guarantees are not claimed.

## Testing and latest verification

After the guarded legacy-index migration, the developer independently reported **113/113 tests passed**, with all five MongoDB integration suites executed and no skips (10570.1435 ms). ESLint completed without errors. The production build passed with Vite 7.3.8, 1,807 modules transformed in 3.79 seconds (HTML 0.65 kB, CSS 103.54 kB, JavaScript 430.19 kB). The developer reported migration output `removed: true`, `alreadyAbsent: false`, `preservedIndex: referenceNumber_1`. The earlier 102/102 run and Codex's 80 runnable tests with five suite-level MongoDB skips remain historical evidence. See [docs/TESTING.md](docs/TESTING.md) for the full history and attribution.

## Code0 activities

### AI-assisted development experience

Code0 supported development with read-only architecture and security reviews, incident-collaboration design recommendations, test-coverage recommendations, and debugging/submission-readiness analysis. Codex implemented the application, tests, focused fixes, and documentation. The developer independently ran the supplied test, lint, build, and MongoDB migration verification steps. Code0 did not modify source files or run the final developer verification. Activity records:

1. [Architecture analysis](docs/CODE0_ARCHITECTURE_REVIEW.md)
2. [Security review](docs/CODE0_SECURITY_REVIEW.md)
3. [Incident collaboration feature analysis](docs/CODE0_FEATURE_ENHANCEMENT.md)
4. [Test coverage assessment](docs/CODE0_TEST_COVERAGE_REVIEW.md)
5. [Debugging, optimization, and repository readiness](docs/CODE0_DEBUGGING_OPTIMIZATION.md)

## Screenshots

The following screenshots are actual files in [`docs/screenshots/`](docs/screenshots/):

### Account access

![IncidentDesk registration page](docs/screenshots/registration.png)

![IncidentDesk sign-in page](docs/screenshots/sign-in.png)

### Role dashboards

![Reporter dashboard](docs/screenshots/reporter-dashboard.png)

![Technician dashboard](docs/screenshots/technician-dashboard.png)

![Administrator dashboard](docs/screenshots/admin-dashboard.png)

Only these five privacy-reviewed screenshots are retained in the public repository: registration, sign-in, and reporter, technician, and administrator dashboards. The landing-page and report-incident captures were moved outside the repository to a private Desktop folder because they showed personal identifiers. They are not linked here. Future captures can include incident list/detail, discussion, notifications, user management, and a narrow mobile view. Do not include passwords, tokens, private incident content, or real personal data.

## Known limitations and verification status

- Browser-based role, layout, responsive, and end-to-end verification remains pending; automated tests do not prove rendered UI behavior. See [docs/BROWSER_VERIFICATION.md](docs/BROWSER_VERIFICATION.md).
- Independent manual source-code inspection remains pending. The developer reported the migration against the local application database and a subsequent full 113/113 run using all five isolated MongoDB integration suites.
- The SLA monitor runs only while the backend process is running. Notifications use bounded retries and database deduplication but are not transactional or guaranteed exactly once. Each monitor batch selects at most 100 active administrators.
- SLA targets use elapsed calendar hours, not business-hour calendars. No email, SMS, or WebSocket delivery is implemented.
- Logout clears cookies, but a copied stateless JWT cannot be revoked before expiry except through the server's account/session-version checks.
- Representative MongoDB query-plan measurements remain pending.
- The Git inventory still has substantial intended application files untracked. Review the submission inventory before staging; this documentation task does not stage or commit files. See [docs/REPOSITORY_CLEANUP.md](docs/REPOSITORY_CLEANUP.md).
