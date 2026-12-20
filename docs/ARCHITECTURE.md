# Architecture

## Workspace shape

The repository is one npm workspace with a React/Vite client and an Express API. The root owns the package lock, shared lint configuration, and commands coordinating both packages. API endpoints use the `/api/v1` prefix.

## Server boundaries

- `src/config/` validates environment values and owns the Mongoose connection lifecycle.
- `src/routes/` registers endpoint paths and middleware.
- `src/controllers/` validates HTTP input and shapes responses.
- `src/services/` contains authentication, user repository, and CSRF decisions.
- `src/models/` defines persistence constraints and references.
- `src/middleware/` handles CSRF checks, authenticated users, active accounts, roles, errors, and 404s.
- `src/utils/` holds response and cookie helpers.

`createApp` accepts injectable auth services and repositories for tests. The standalone server validates the environment and awaits a successful HTTP bind before attempting MongoDB connection or SLA monitor initialization. A bind failure closes any listening resource, skips database/monitor initialization, logs only the configured port and a sanitized error code, and exits with a nonzero status. MongoDB failure after a successful bind leaves HTTP liveness available and readiness not ready. Graceful shutdown closes HTTP and Mongoose.

## Database models

`User` stores normalized unique email, name, bcrypt `passwordHash`, an internal password-policy version, role, account activity, last login, and timestamps. The role defaults to `reporter`. The hash and policy version are excluded from ordinary queries and serialization. Public registration uses a strict Zod object with no role field and the service always creates a reporter. New registrations and provisioned admins use policy version 2 and must be at most 72 UTF-8 bytes. Preexisting accounts retain policy version 1 login compatibility; bcrypt's historic 72-byte truncation behavior remains for those accounts until a separately planned password migration.

`Incident` stores a unique generated reference, title and description, a constrained category, priority and status, reporter and technician references, resolution notes, lifecycle dates, timestamps, and a Mongoose version key. Priorities are `low`, `medium`, `high`, and `critical`; statuses are `reported`, `assigned`, `in_progress`, `resolved`, and `closed`. Categories are `hardware`, `software`, `network`, `security`, `access`, and `other`.

`Counter` uses one MongoDB document per UTC year. An atomic `$inc` allocates an `INC-YYYY-NNNNNN` sequence; the `referenceNumber` unique index is the final safeguard. First-use concurrent upserts retry after a duplicate-key race. If an allocated reference collides with an existing modern incident reference, the service aggregates the greatest stored suffix for that UTC year, atomically raises the counter with `$max`, then reserves a fresh value and retries a bounded number of times. `$max` cannot move a concurrently advanced counter backwards. A failure after allocation can leave a harmless sequence gap. Existing references are preserved and allocated references are never reused by the application. A separately confirmed legacy unique index on `reference` is not part of the schema and requires the explicit dry-run-first migration script; counter reconciliation cannot remove that legacy constraint.

`SystemLock` is a short-lived MongoDB-backed guard shared by technician assignments and staff role/status changes. It serializes active-technician checks against deactivation/demotion, and protects the last-active-admin count-and-update workflow for processes using the same MongoDB database without requiring multi-document transactions. The guard uses a 30-second lease and is not a general-purpose distributed-lock service; guarded operations are expected to complete within that lease.

`ActivityLog` stores incident and actor references, a constrained action, safe before/after values, metadata, and creation time. Validation recursively rejects keys that indicate passwords, hashes, tokens, secrets, authorization headers, cookies, or credentials. Incident details are represented by changed field names instead of copying free-text descriptions or resolution notes into audit records.

The application database is `incidentdesk`. Each MongoDB integration suite derives a unique database name for that suite and test process from the validated `MONGODB_TEST_URI` base (default `incidentdesk_test`). Generated names differ from the application database and retain the `_test` suffix. Tests clean only generated IDs/emails, never drop databases or mutate application records. The Node test runner remains parallel; suite-specific namespaces prevent one suite's active-admin fixtures and incidents from affecting another suite's monitor queries.

## Authentication and session

Registration and login validate request bodies with Zod, use bcrypt, and sign a 15 minute HS256 JWT with issuer and audience constraints. New passwords are checked by UTF-8 byte length, not just character count. JWTs are not returned in JSON and are stored in the HTTP-only `incidentdesk_session` cookie. The cookie is `SameSite=Lax`, uses `Secure` in production, and is scoped to `/api/v1`. Logout clears the cookie. This is a stateless session: logout does not revoke a copied token, which remains valid until expiry.

`GET /api/v1/auth/me` verifies the cookie and reloads the account from MongoDB. It therefore observes role and active-account changes rather than trusting role claims embedded in a token. Missing or invalid sessions return `401`; inactive accounts return `403`.

## CSRF and CORS

All state-changing `/api/v1` requests require the `incidentdesk_csrf` cookie and an identical `X-CSRF-Token` header. The value contains an issue time, random nonce, and HMAC-SHA-256 signature using a dedicated secret. The signature input includes a derived binding for the current session cookie, or an explicit anonymous context, without putting the JWT or derived binding in the returned token. Tokens expire server-side after 15 minutes. Signature checks and cookie/header equality checks use timing-safe comparisons.

`GET /api/v1/auth/csrf` initializes the cookie and returns the header value. Login and registration issue a fresh session-bound CSRF pair along with the session. An expired or malformed session cookie can still obtain a new CSRF token and attempt login. Logout clears both cookies, after which the client initializes a new pair before its next mutation. The React client shares a single in-flight CSRF initialization promise, keeps the token in memory, and clears it after a CSRF rejection. Axios sends credentials. CORS allows only the configured client origin with credentials; wildcard credentialed origins are not used.

## Authorization

`createAuthMiddleware` provides authentication, active-account, and role checks. Incident queries apply server-side scopes: admins can see all incidents; reporters can see incidents they reported; technicians can see incidents assigned to them and incidents they reported. A user who cannot see a requested incident receives `404` to avoid exposing its existence. Reporters can edit their own unassigned reports while status is `reported`. Only admins can assign or reassign. Assigned technicians and admins can move `assigned` to `in_progress`, then `in_progress` to `resolved`; only admins can close a resolved incident. Closed incidents are read-only.

Generic updates accept only title, description, category, and priority. Status and assignment use dedicated endpoints, so callers cannot bypass lifecycle rules through mass assignment. Assignment targets must be active technicians. Technicians with unresolved assigned incidents cannot be demoted or deactivated until an administrator reassigns the work. A MongoDB-backed lock protects the last active administrator from concurrent demotion/deactivation. These checks are all enforced by the API; frontend role checks only shape navigation.

Admin provisioning is a separate CLI script. It prompts for a hidden password, uses the same 72 UTF-8 byte validation as registration, hashes the password, refuses duplicates, and is never invoked during API startup.

## Client

The client has a shared site layout, API client, authentication service, `AuthProvider`, `useAuth`, protected routes, role route checks, account screens, and a responsive authenticated workspace. Incident list, create, detail, assignment, lifecycle, activity, and admin user-management pages use the versioned API. Every mutation obtains the in-memory CSRF token first; one retry is allowed only after an explicit CSRF rejection, which occurs before the route handler.

It restores the session with `GET /auth/me`; an initial `401` means guest state and is handled quietly. Authenticated user serialization reuses the user loaded by middleware, so `/auth/me` performs one user lookup. Overlapping health and session GETs share in-flight promises during React StrictMode development replay; session generations prevent an obsolete response from being reused after login, registration, or logout. Session expiry clears client auth state without retrying the failed request. No auth token is stored in localStorage.

## Incident API and consistency

- `POST /api/v1/incidents` reports an incident. Reporter identity always comes from the authenticated session.
- `GET /api/v1/incidents` returns a role-scoped page with allowlisted filters, bounded literal search against reference/title, and allowlisted deterministic sorting.
- `GET /api/v1/incidents/:id` returns a visible incident or `404`.
- `PATCH /api/v1/incidents/:id` edits only permitted details and requires the current version.
- `PATCH /api/v1/incidents/:id/assign` assigns/reassigns an active technician and requires the current version.
- `PATCH /api/v1/incidents/:id/status` applies one permitted lifecycle transition and requires the current version.
- `GET /api/v1/incidents/:id/activity` returns a visibility-scoped chronological page.
- `GET /api/v1/users` and `GET /api/v1/users/technicians` are admin-only safe, paginated user lists. `PATCH /api/v1/users/:id/role` and `PATCH /api/v1/users/:id/status` provide controlled admin changes.

List responses contain `incidents` and `{ page, pageSize, total, totalPages }`. Detail and mutation responses use the common success envelope. Validation failures use `400`, missing authentication `401`, forbidden operations `403`, invisible/missing records `404`, invalid lifecycle or stale versions `409`, and duplicate unique values `409`.

Updates use compare-and-swap filters on `_id` and `__v`, then increment the version atomically. Competing changes cannot silently overwrite each other; a stale client receives `409 VERSION_CONFLICT` and must reload. Assignment and status rules are checked before the conditional write, with the version condition preventing a race from applying stale decisions.

The deployment may be a standalone MongoDB server, so the application does not claim multi-document transaction support. An incident write is committed first; its audit entry is then written separately. If activity persistence fails, the incident remains updated and the successful response includes `activityRecorded: false`; the server emits a generic action-only log. This is an explicit partial-history possibility rather than a transactional guarantee. Activity records have no public edit/delete route.

Reassignment preserves the current status and `startedAt` timestamp when work is already in progress. It updates the assignee and `assignedAt`, records a reassignment event, and leaves the new technician to continue the same incident. Resolved and closed incidents cannot be reassigned.

## Security configuration

`JWT_SECRET` and `CSRF_SECRET` are required, independently generated, and distinct. They are stored only in ignored local environment files. CORS is an explicit origin with credentials, JSON bodies are bounded, Helmet is enabled, and each app instance gets its own authentication rate limiter (10 attempts per 15 minutes by default). The secure cookie flag is enabled in production. Deployment behind TLS and any reverse proxy must preserve the configured origin and secure transport.

Duplicate registration currently returns `409 EMAIL_EXISTS`, which can reveal whether an email is registered. This account-enumeration tradeoff is accepted for this assessment phase. Stateless logout also cannot revoke a copied JWT before its short expiry.

## Dashboard analytics (Phase 4)

`GET /api/v1/dashboard?range=7d|30d|90d` returns the dashboard in one authenticated request. Query parsing is strict. The server reuses the incident visibility filter used by incident listing: admins see organization-wide incidents, technicians see incidents assigned to or reported by themselves, and reporters see only incidents they reported. The scope is applied before incident facets, trends, distributions, and recent-incident queries. Recent activity joins each activity to its incident and applies the same visibility condition inside the lookup pipeline; only action, timestamp, safe incident identifiers/title, and actor display fields are projected. Activity metadata is not returned.

The summary and distributions use MongoDB aggregation pipelines rather than loading the incident collection into application memory. Summary count facets, creation cohort, and resolution-event average are computed from one visibility-scoped aggregation. Trend series group creation events by `createdAt` and completion events by `resolvedAt`; UTC date strings are used and missing dates are zero-filled in the bounded 7/30/90-day result. The range includes today plus the preceding N−1 whole UTC calendar days. `range.start/end` are UTC calendar dates. The current snapshot cards and priority/status/category distributions cover all currently visible incidents, irrespective of date range; trend and average-resolution metrics are event-date-window metrics.

Each distribution is an ordered array of labelled `{ key, count }` entries. Priority order is the model enum order: `low`, `medium`, `high`, `critical`. A missing priority is represented by its own key with count `0`; consumers should associate counts with keys rather than infer meaning from an unlabeled numeric vector. The frontend renders each returned key and count directly. The aggregation’s group output order is not relied on; the service normalizes grouped counts into this stable contract.

Administrator resolution rate is the count of incidents in the selected creation-date cohort whose current status is resolved or closed, divided by the cohort size; it is `0` for an empty cohort. Average resolution duration is the average valid `resolvedAt - createdAt` in hours for visible resolved/closed incidents whose `resolvedAt` falls in the selected event-date window; invalid ordering and missing timestamps are excluded, and no samples returns `null`. Technician assigned and reported counts are separate dimensions and are not added together; an incident satisfying both remains one incident in the visible union used for trends and distributions. Reporter metrics are based only on reported incidents. Technician workload is queried and returned only for administrators.

Recent incident and activity results are bounded to eight; role work queues are bounded to six. Technician names are fetched in one batched query for the bounded workload results. Dashboard queries use reporter, assignee/status, status/priority/update, createdAt, resolvedAt, and recent updatedAt indexes; the activity collection also has a recent-created index. Grouping still performs aggregation work over the selected visible records. No cache, polling, transaction, or external analytics service is used. Frontend dashboard requests share an in-flight promise per user/range to absorb development StrictMode replay, and stale component effects cannot replace newer selected-range data.

The authenticated workspace route `/workspace` is the dashboard; `/workspace/incidents` is the existing incident queue. The date selector offers 7, 30, and 90 UTC days. SVG trend and distribution/workload visuals have textual summaries or accessible labels and zero-data states. Admin quick links filter the shared incident list for unassigned and critical active incidents; technicians and reporters have links to their existing authorized list filters.

## SLA, notifications, and CSV export (Phase 5)

The centralized SLA policy uses elapsed UTC calendar hours: critical 4, high 24, medium 48, and low 72. Incident creation stores `slaTargetMinutes`, `slaDueAt`, and `slaPolicyVersion`; clients cannot set these fields. Active priority changes recalculate the deadline from original `createdAt`, while assignment, reassignment, and status changes do not reset it. Resolved/closed outcomes use `resolvedAt`; closing preserves the outcome. Legacy incidents without SLA fields use deterministic read-time fallback from creation time and priority. When a legacy active incident's priority changes, its prior target and deadline are materialized before the priority changes. No automatic bulk migration runs.

SLA states are `on_track`, `at_risk`, `breached`, `met`, and `missed`. At risk means 25% or less of the target duration remains and the deadline has not passed. Active incidents past deadline are breached. Completed outcomes use `resolvedAt <= slaDueAt` for met; otherwise missed. Dashboard active breach/at-risk/on-track counts are current snapshots; completed met/missed counts and compliance use resolution events in the selected dashboard date window. Compliance is met divided by valid completed outcomes times 100, and is `null` when the denominator is zero. Incident-list SLA filters support active states and completed outcomes. Filtering uses MongoDB query expressions including a legacy fallback rather than loading all incidents into JavaScript.

`GET /api/v1/dashboard` retains existing role visibility and includes bounded `slaAttention` results. `GET /api/v1/incidents` accepts `slaStatus`; `GET /api/v1/incidents/export` applies the same validated filters and role scope. CSV export allowlists columns, caps output at 5,000 records (larger results return an error requesting narrower filters), uses a server-generated filename and no-store headers, and escapes CSV syntax. Formula-leading values are neutralized after scanning leading whitespace/control characters. Reporter/assignee data is limited to display names; credentials, tokens, cookies, and activity metadata are excluded.

Persistent in-app notifications use a recipient-owned `Notification` model with a unique partial index on recipient plus deduplication key. Assignment notifies the new technician; reassignment also notifies the prior technician with generic text and no incident link after access is lost. Lifecycle changes notify the reporter and current assignee where appropriate, excluding the actor. SLA threshold notifications target the currently assigned active technician and active administrators, with deduplicated recipients. Notification reads are recipient-scoped and recheck current incident visibility; a notification cannot grant access to a now-hidden incident. Read and read-all operations are idempotent.

The in-process SLA monitor runs every 60 seconds after database connection and notification-index initialization, only outside test mode. It scans bounded batches and prevents overlapping runs within one process. A failed `sendBatch` receives one immediate retry in the same monitor run. After the bounded attempts, the cursor advances so a repeatedly failing batch cannot starve later incidents; a later cursor wrap revisits the batch. Partial writes are safe to retry through recipient/event deduplication keys. This does not guarantee delivery, exactly-once behavior, or a transaction. The existing database unique deduplication index arbitrates duplicate event writes across processes. Active administrators are selected in a bounded query capped at 100 per event batch; if more than 100 active administrators exist, some will not receive that monitor notification. Bounded recipient pagination is a possible future improvement. Existing overdue incidents are discovered on later scans after restart. Monitoring stops during graceful server shutdown and runs only while the backend is running. Incident/activity/notification writes are separate because standalone MongoDB transactions are not assumed: incident mutation may succeed while activity or notification persistence fails. Responses report `activityRecorded` and `notificationRecorded`; monitor errors are sanitized in logs.

Dashboard and incident-list queries use existing indexes, but representative MongoDB query-plan measurements have not been performed. No index was added from speculation. Incident-list requests have stale-response guards so older responses do not replace current filters; they do not currently abort every superseded network request. Additional cancellation is deferred until browser verification establishes a correctness or resource need.

Phase 5 API additions are `GET /api/v1/notifications`, `GET /api/v1/notifications/unread-count`, `PATCH /api/v1/notifications/:id/read`, `PATCH /api/v1/notifications/read-all`, and `GET /api/v1/incidents/export`. Notification mutations use existing authentication and CSRF middleware. CSV export uses existing dependencies; no package dependency was added for Phase 5.

## Incident collaboration (Phase 5A)

Incident discussion is stored separately from audit activity in the `IncidentComment` model: incident reference, author reference, trimmed body (1–2,000 characters), `public` or `internal` visibility, and UTC creation timestamp. The compound index on incident, visibility, creation time, and `_id` supports scoped chronological pagination. Lists sort ascending by `(createdAt, _id)` and cap `pageSize` at 100.

`GET /api/v1/incidents/:id/comments` and `POST /api/v1/incidents/:id/comments` reuse active authentication and the existing incident visibility filter; POST also passes through global CSRF validation. Public comments are visible to users who can view the incident. Internal notes and their pagination totals are available only to admins and the currently assigned technician. A technician viewing an incident they reported but are not assigned to receives public-only access. A former assignee retains public comments only after reassignment. For reporters and former/unassigned technicians, the visibility condition is part of both the comment query and `countDocuments`, preventing hidden internal-note counts from leaking. Missing or inaccessible incident IDs return the existing non-enumerating 404 response. Authors are populated with only `name role`; API serialization returns id, name, and role, never email.

Closed incidents remain readable but reject comment creation with `409 INCIDENT_CLOSED`. Request bodies are strict, trimmed, and bounded to 1–2,000 characters. Only admins and current assignees can request internal visibility; other authorized viewers can post public comments. Comments have no public edit or delete operations.

The React `IncidentDiscussion` component uses the authenticated API service, a public/internal selector for authorized staff, plain React text rendering, character counter, load-more pagination, loading/empty/error states, and a submission ref guard. Public is the initial visibility. The form is read-only for closed incidents. UI permission checks are for usability; the server performs all authorization.

Incident detail and discussion client state is keyed by incident ID and authenticated user ID/role; discussion state also keys on current internal-note capability and closed status. Render-time scope comparison hides data from the previous scope immediately, rather than waiting for effect cleanup. Request generation checks and abort signals prevent stale read completions from applying after navigation or unmount. A write already sent to the server cannot be cancelled reliably; its completion is ignored when the UI scope has changed. Comment pagination validates an integer page from 1 through 1,000 and keeps page size at 1–100, bounding the largest offset to 99,900.

Comment authorization and persistence remain separate operations. Every request reads the current incident visibility/status before listing or creating comments. Requests begun after a committed reassignment or closure observe the new state. An already-authorized in-flight request can finish after that state change. This check-then-write behavior is covered deterministically but does not provide strict atomic revocation, and no global lock or transaction is used. The compound comment index is retained; explain-plan measurement is pending until MongoDB is available. Test databases use unique suite/process namespaces derived from `MONGODB_TEST_URI` and retain `_test`; cleanup removes only recorded fixtures. Database and index files may accumulate because tests do not drop databases.

**Code0 attribution:** The developer states that Code0 completed Phase 5A feature analysis and recommendations. The detailed report and verbatim prompt were not included in the supplied request, so no additional findings are reconstructed. Codex implemented the source from the supplied requirements. Code0 source implementation review remains pending.

## Phase 5A.5 review remediation

Code0's read-only review reported a Medium stale incident/discussion state finding, two Low findings (comment pagination lacked a practical upper bound; authorization and comment persistence were separate operations), and three Informational findings. The supplied review details specifically identify comment index efficiency and generated test database/index accumulation; the description of the third Informational finding was not supplied and is not reconstructed. Query-plan measurements remain pending. Code0 did not edit files or execute verification. Codex implemented client scope isolation, bounded pagination, unique suite/run test namespaces, and deterministic tests for the selected request concurrency policy. No database drop or distributed locking is implemented.

### SLA monitor test isolation

The SLA monitor is organization-wide within its connected application database: each run selects eligible active incidents, active administrators, and active assigned technicians. Its recipient scope must remain global to the application. Integration tests therefore isolate at the database level, not by narrowing monitor production queries or changing expected counts. Each auth, comments, dashboard, incident, and notification test file receives a unique validated `*_test` database namespace per execution. The root Node test runner can continue parallelizing files. Test cleanup removes only fixtures recorded by that suite; it never drops the generated database or touches `incidentdesk`. SLA tests verify recipient IDs and the per-recipient deduplication key, along with exclusion of inactive admins and unrelated technicians.

## Account settings and session invalidation (Phase 6C.3D)

All active authenticated roles can access `/workspace/settings`. `GET /api/v1/auth/me` supplies the current safe profile. `PATCH /api/v1/auth/profile` accepts only a trimmed name and always updates the authenticated account; email, role, status, ID, and privileged fields are not accepted. Profile responses use the same allowlisted public-user serializer as session restoration.

`PATCH /api/v1/auth/password` requires an active authenticated session, valid CSRF token, the current password, and a new password validated by the existing 12-character, character-class, 72-byte UTF-8 bcrypt policy. Password changes have their own rate limiter. The service verifies the current bcrypt hash, rejects password reuse, hashes the new password, then performs one conditional MongoDB update matching the current hash and authentication version. Competing changes cannot silently overwrite each other: only one matching update succeeds; stale attempts receive 409. The endpoint clears the current auth and CSRF cookies after success.

User records have an internal `authVersion` defaulting to zero and excluded from normal selection. Signed JWTs include the version. Authentication reloads the user and compares the claim to the stored version on every request. A successful password change increments the version, invalidating every previously issued session, including sessions in other browsers. Legacy user documents without the field and older signed tokens without the claim are interpreted as version zero, so existing accounts remain compatible until their next password change. This is server-side invalidation without a token denylist; it does not revoke unrelated copied tokens for ordinary logout before their expiry.

The appearance preference is `light`, `dark`, or `system`. A small pre-render script applies the saved appearance from local storage to the root element before the app stylesheet loads. The React theme provider validates and safely reads/writes the non-sensitive `incidentdesk-appearance` preference, applies the resolved `data-theme`, and listens for operating-system scheme changes while System is selected. The workspace header's compact appearance menu and the Settings control share one provider. Existing semantic light styles remain the default and dark rules are activated through explicit root theme selectors rather than fixed OS-only media queries. Local storage contains appearance preference only; no credentials or JWTs are stored there.

Notification preference controls are intentionally omitted. Current notifications are produced by incident mutation paths and the separate SLA monitor; preferences would need to be enforced consistently at each producer, and a UI-only toggle would be misleading. Existing essential assignment, lifecycle, and SLA notification behavior is unchanged.

## Account settings API additions

- `PATCH /api/v1/auth/profile` — active authenticated self-service name update; strict body; CSRF protected.
- `PATCH /api/v1/auth/password` — active authenticated password update; strict body; CSRF protected; separately rate limited; clears the current cookies and increments the server-checked authentication version.

No new external dependency or notification preference schema was added. The only account model addition is the internal authentication version field.
