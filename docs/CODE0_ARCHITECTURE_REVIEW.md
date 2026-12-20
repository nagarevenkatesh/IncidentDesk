# Code0 Activity 1 — Architecture Analysis

## Attribution and scope

**Original analysis:** Code0 VS Code Extension. The developer reports that the same architecture-analysis prompt was given to Codex and Code0 simultaneously. Code0 analysed actual local working-tree files; its repository index had no entry for this checkout.

**Documentation transcription and Mermaid formatting:** Codex, using the Code0 findings supplied by the developer. The diagrams below are reconstructed from those findings; they are not screenshots or exported diagrams from Code0.

This document records the supplied static analysis. It is not an independent security audit or a new test run. Code0 reported that its session did not run tests, lint, build, database operations, or browser verification.

## Repository understanding

IncidentDesk is a single npm workspace containing a React/Vite frontend and Express/Mongoose backend. Phase 2 authentication and role-aware placeholder pages are implemented. Incident workflow endpoints and services have not been implemented.

The repository includes root workspace scripts and ESLint configuration; React routes, authentication state, API services, and reusable components; Express startup, environment and database configuration, routes, controllers, services, middleware, and models; and architecture, testing, and AI usage documentation.

## Frontend architecture

- `client/src/main.jsx` mounts `App` inside `React.StrictMode`.
- `App.jsx` configures `BrowserRouter`, `AuthProvider`, `SiteLayout`, and public and protected routes.
- `HomePage.jsx` and `AuthPage.jsx` implement the landing and account screens.
- `WorkspacePage.jsx` contains workspace and role-specific placeholders.
- `AuthContext.jsx` manages user state, session restoration, login, registration, and logout.
- `ProtectedRoute.jsx` implements frontend authentication and role checks.
- `services/api.js` configures Axios credentials and session-expiry/CSRF events.
- `services/authService.js` manages authentication calls, in-memory CSRF tokens, and shared CSRF initialization.
- Theme behavior follows CSS `prefers-color-scheme`; there is no user-controlled theme toggle.

## Backend architecture

- `server.js` validates configuration, starts HTTP, connects to MongoDB, and handles shutdown.
- `app.js` configures security middleware, request parsing, dependency injection, CSRF, routes, and error handling.
- Routes map requests to controllers; controllers validate input and shape responses.
- Services implement authentication logic; the user repository handles Mongoose queries.
- Middleware verifies CSRF tokens, JWTs, active accounts, and roles.
- Models define validation, references, and indexes.
- Liveness is independent of database readiness.

### Reconstructed diagram: overall MERN architecture

```mermaid
flowchart LR
  subgraph Client[React and Vite client]
    Entry[main.jsx and React.StrictMode]
    App[App.jsx and BrowserRouter]
    AuthState[AuthProvider and AuthContext]
    Pages[HomePage, AuthPage, WorkspacePage]
    Guards[ProtectedRoute and role checks]
    ClientServices[Axios API and authService]
    Entry --> App
    App --> Pages
    App --> Guards
    App --> AuthState
    Pages --> AuthState
    AuthState --> ClientServices
  end

  subgraph Server[Express and Mongoose API]
    Startup[server.js]
    Application[app.js]
    Routes[Routes]
    Controllers[Controllers and Zod validation]
    Middleware[CSRF, JWT, active-account and role middleware]
    Services[Authentication services]
    Repository[User repository]
    Models[User, Incident and ActivityLog models]
    Startup --> Application
    Application --> Middleware
    Application --> Routes
    Routes --> Controllers
    Controllers --> Services
    Middleware --> Repository
    Services --> Repository
    Repository --> Models
  end

  Database[(MongoDB)]
  ClientServices -->|HTTP and cookies| Application
  Models --> Database
```

## Request and authentication flow

### Reconstructed diagram: frontend-to-backend login request flow

```mermaid
flowchart LR
  Form[AuthPage.onSubmit]
  Context[AuthContext.login]
  Service[authService.login]
  ProtectedPost[protectedPost]
  Axios[Axios with credentials]
  Express[Express middleware]
  Csrf[CSRF validation]
  Limiter[Authentication rate limiter]
  Controller[Controller and Zod validation]
  AuthService[Authentication service]
  Repository[userRepository.findByEmail]
  Mongo[(MongoDB)]

  Form --> Context --> Service --> ProtectedPost --> Axios --> Express --> Csrf --> Limiter --> Controller --> AuthService --> Repository --> Mongo
```

The controller returns a safe user response and sets authentication cookies.

### Reconstructed diagram: login and session sequence

```mermaid
sequenceDiagram
  actor Person as User
  participant Page as AuthPage
  participant State as AuthContext
  participant Client as authService and Axios
  participant API as Express API
  participant Guard as CSRF and rate-limit middleware
  participant Controller as Auth controller
  participant Service as Auth service
  participant Repo as User repository
  participant DB as MongoDB

  Person->>Page: Submit email and password
  Page->>State: login(credentials)
  State->>Client: login(credentials)
  Client->>Client: protectedPost obtains CSRF token if needed
  Client->>API: POST /api/v1/auth/login with cookie and X-CSRF-Token
  API->>Guard: Apply CSRF check and authentication rate limit
  Guard->>Controller: Continue when request is valid
  Controller->>Controller: Validate request with Zod
  Controller->>Service: Authenticate credentials
  Service->>Repo: findByEmail(normalizedEmail)
  Repo->>DB: Find user
  DB-->>Repo: User record
  Repo-->>Service: User and selected password hash
  Service->>Service: Compare password, check active state, update lastLoginAt, sign JWT
  Service-->>Controller: Safe profile and signed token
  Controller-->>API: JSON profile and session cookies
  API-->>Client: Session response and rotated CSRF token
  Client-->>State: Authenticated user
  State-->>Page: Navigate to workspace
```

## Authentication implementation reported by Code0

Registration uses strict Zod validation, normalized email, bcrypt hashing, and an explicit `reporter` role. Duplicate-email errors are handled. Login checks credentials and account activity, updates `lastLoginAt`, and issues a JWT.

JWTs use HS256, issuer and audience validation, a subject identifier, and a default 15-minute expiration. The session cookie is HTTP-only, `SameSite=Lax`, scoped to `/api/v1`, and `Secure` in production.

CSRF uses a random nonce, HMAC-SHA-256 signature, and matching cookie/header validation. Tokens rotate after login and registration. Logout clears both cookies. `GET /auth/me` restores the session; an anonymous `401` is expected and treated as guest state. Backend authentication reloads the user from MongoDB to verify current account activity and role.

Role middleware exists, but incident-specific backend authorization is planned for Phase 3.

## Database architecture

- **User:** normalized unique email, hidden bcrypt password hash, enumerated role, active-account flag, login timestamp, and creation/update timestamps.
- **Incident:** unique reference number, validated title, description and category, severity and status enums, reporter and optional assignee references, resolution fields, and timestamps.
- **ActivityLog:** incident and actor references, action, flexible previous/new values and metadata, with recursive validation against credential-related key names.

Integration tests use `MONGODB_TEST_URI` and clean up only test-created records.

### Reconstructed diagram: model relationships

```mermaid
erDiagram
  USER ||--o{ INCIDENT : reports
  USER o|--o{ INCIDENT : assignedTo
  USER ||--o{ ACTIVITY_LOG : acts
  INCIDENT ||--o{ ACTIVITY_LOG : records

  USER {
    ObjectId id PK
    string name
    string email UK
    string passwordHash
    string role
    boolean isActive
    datetime lastLoginAt
    datetime createdAt
    datetime updatedAt
  }

  INCIDENT {
    ObjectId id PK
    string referenceNumber UK
    string title
    string description
    string category
    string severity
    string status
    ObjectId reportedBy FK
    ObjectId assignedTo FK
    string resolutionNotes
    datetime resolvedAt
    datetime closedAt
    datetime createdAt
    datetime updatedAt
  }

  ACTIVITY_LOG {
    ObjectId id PK
    ObjectId incidentId FK
    ObjectId actorId FK
    string action
    Mixed previousValue
    Mixed newValue
    Mixed metadata
    datetime createdAt
  }
```

## Architectural strengths

1. Express application construction is separated from server startup.
2. Dependency injection enables authentication tests without MongoDB.
3. Request validation is strict and JSON payloads are bounded.
4. Credential errors are generic and authentication is rate limited.
5. CORS is explicitly credentialed and Helmet is enabled.
6. Password hashes are excluded from ordinary queries and responses.
7. Active-account and role checks use current database state.
8. Liveness and readiness are independent.
9. HTTP and MongoDB shutdown is graceful.
10. Documentation distinguishes implemented functionality from planned features.

## Confirmed findings and recommendations

The static review confirmed no critical or high-severity architectural issues.

### Finding 1 — Medium: redundant session-restoration database lookup

`authentication.js` loads the user by JWT subject. `authController.js` then calls `getActiveUser` in `authService.js`, which performs another lookup. Reuse the authenticated user while preserving safe serialization and active-account verification.

### Finding 2 — Low: duplicate development startup requests

`main.jsx` enables `React.StrictMode`. `AuthContext.jsx` and `HomePage.jsx` fetch data on mount. Development effect replay can duplicate session and health requests. Consider safe request deduplication; do not disable StrictMode merely to hide duplicate effects.

### Finding 3 — Low: duplicate unique-index declarations

`User.js` declares the email unique index on both the field and through an explicit schema index. `Incident.js` similarly duplicates the `referenceNumber` unique index. Retain one declaration per unique field while preserving uniqueness constraints.

### Finding 4 — Low: integration setup can hide configuration errors

`auth.test.js` catches environment parsing and connection errors and converts them into suite skips. Distinguish actual MongoDB unavailability from malformed configuration and unexpected setup failures.

### Finding 5 — Informational: backend role authorization is a foundation, not incident policy

Frontend role checks do not authorize backend requests. Phase 3 must enforce role, ownership, and assignment rules on incident endpoints.

## Database recommendations

- Define lifecycle and timestamp invariants.
- Validate assignment/status combinations.
- Define safe reference-number generation.
- Narrow or validate `ActivityLog` Mixed field structures.
- Review indexes against actual Phase 3 query patterns.

## Code0 environment and verification limitations

The supplied report records that Code0 observed Node.js **v25.2.1**, npm **11.6.2**, and usable `npm.cmd`; the PowerShell npm shim was blocked by execution policy. Code0 reported a successful TCP connection to `127.0.0.1:27017`, but did not verify a MongoDB handshake or database operations. Both local environment files existed, and secret values were not read.

Code0 inspected source files, manifests, Git status, diffs, and existing documentation. It did not execute tests, lint, build, database operations, or browser verification.

Historical Phase 2 results supplied in the report were 12 tests passed, eight database-backed cases not executed, lint passed, and production build passed. Browser verification was pending. These are historical results, not new Code0 verification results.

The report states that `README.md` was modified while application directories, documentation, and workspace manifests were untracked. Code0 preserved the working tree. Its session had read-only filesystem permissions, preventing it from creating this review document or updating `docs/AI_USAGE.md`. No application files or database records were modified during that Code0 activity.

## Phase 3 readiness

The architecture is suitable for Phase 3 planning. Database connectivity and authentication runtime behavior still require verification.

Recommended next steps from the report:

- Address the redundant session lookup.
- Consolidate duplicate schema index declarations.
- Improve integration test failure reporting.
- Define incident lifecycle invariants.
- Enforce backend role, ownership, and assignment authorization.
- Add focused incident regression tests.

## Pending independent verification checklist

- [ ] Verify a MongoDB handshake and readiness against the configured local database.
- [ ] Verify registration, login, session restoration, and logout against MongoDB.
- [ ] Verify current account activity and role enforcement using persisted users.
- [ ] Run tests, lint, and production build; record actual outputs and skipped cases.
- [ ] Review the four reconstructed diagrams against the supplied report.
- [ ] Perform browser verification of the account flows when the local services are available.

## Later implementation and final submission evidence

The repository and feature-status statements above describe the Code0 Phase 2 snapshot, not the current repository: incident workflows, dashboard, SLA, notifications, CSV export, and incident discussion were implemented in later phases by Codex. Code0 supplied the original analysis; Codex transcribed and formatted this report and reconstructed its diagrams from supplied findings. The developer now independently reports the final suite at 102/102 passed with all five MongoDB integration suites executed, plus successful lint and production build. Code0 did not run that verification. Browser verification and independent manual source inspection remain pending; the test result does not establish them.
