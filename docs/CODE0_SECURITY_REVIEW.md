# Code0 Activity 2 — Security Review and Refactoring

## Attribution and review scope

**Original review:** Code0 VS Code Extension, in read-only mode, against the existing IncidentDesk repository. The findings and historical results below were supplied by the developer in the Phase 2B request.

**Implementation and verification:** Codex implemented the confirmed fixes and regression tests in the existing workspace, then ran the commands recorded here. Codex did not attribute those code changes or verification runs to Code0. Independent developer automated test execution is now verified; manual source-code inspection and browser verification remain pending.

Scope covered authentication, bcrypt password handling, JWTs and cookies, session restoration, logout, inactive accounts, CSRF/CORS, role middleware, admin provisioning, integration-test setup, rate limiting, frontend request lifecycle, validation, error/log handling, database isolation, environment configuration, and available dependency evidence. No critical or high-severity architectural issue was reported.

## Code0 findings and evidence

### Medium severity — CSRF tokens were not session-bound or time-limited

**Evidence supplied by Code0:** CSRF HMAC signatures covered a nonce and global secret only; tokens had no server-enforced expiry. A token was not cryptographically bound to the current authenticated session.

**Codex fix:** The signed token now carries an issue timestamp and nonce. Its HMAC input includes a derived binding from the current session JWT, or an explicit anonymous context. The derived binding and JWT are not serialized in the CSRF response. The server enforces a 15-minute lifetime, verifies HMAC and cookie/header equality with timing-safe comparisons, and rotates tokens after login and registration. Logout clears both cookies. Expired or malformed session cookies can still obtain a CSRF token and submit a fresh login.

**Regression coverage:** anonymous and authenticated validity, cross-session rejection, rejection of an anonymous token after authentication, stale/malformed/modified/expired token rejection, login/registration rotation, missing and mismatched cookie/header, expired or malformed session recovery, and logout cookie clearing.

### Medium severity — bcrypt truncates passwords after 72 UTF-8 bytes

**Evidence supplied by Code0:** a bcrypt demonstration showed distinct password inputs with the same first 72 bytes comparing as equivalent. Registration and admin provisioning previously accepted up to 128 characters without checking UTF-8 byte length.

**Codex fix:** A shared server-side Zod password schema now preserves the existing minimum requirements and rejects new passwords above 72 UTF-8 bytes. Registration, the authentication service, and admin provisioning use it. The frontend mirrors the byte limit with `TextEncoder` and shows a direct validation message; passwords are never silently truncated.

**Compatibility decision:** new registration and provisioned admin accounts use internal password policy version 2 and reject login inputs beyond 72 bytes. Existing records default to legacy policy version 1 and retain previous bcrypt comparison semantics, avoiding a silent lockout. A long legacy password still has bcrypt's historic suffix-truncation behavior. No password reset or migration is performed automatically.

**Regression coverage:** exact 72-byte acceptance, 73-byte rejection, multibyte Unicode over-limit rejection, registration/service validation, shared admin validation, new-account suffix rejection, and legacy-account compatibility.

### Low severity — redundant `/auth/me` database lookup

**Evidence supplied by Code0:** authentication middleware loaded the user by JWT subject; the controller then called a service that queried the same user again.

**Codex fix:** `/auth/me` now serializes the middleware-loaded user through an explicit allowlist. Active-account middleware still runs first, and password hashes remain excluded.

**Regression coverage:** the injected-repository test resets a lookup counter and confirms session restoration performs exactly one user lookup; safe response fields and `401`/`403` behavior are also covered.

### Low severity — duplicate unique-index declarations

**Evidence supplied by Code0:** `User.email` and `Incident.referenceNumber` each declared uniqueness both on the schema field and in an explicit unique index.

**Codex fix:** retained each field-level unique constraint and removed its duplicate explicit declaration. Compound/query indexes remain. No database indexes are dropped or synchronized destructively.

**Regression coverage:** schema inspection confirms exactly one unique declaration for each field. Integration tests also contain duplicate-email and duplicate-reference cases, but those cases did not execute in the current environment.

### Low severity — integration setup converted unrelated failures into skips

**Evidence supplied by Code0:** a broad catch included environment parsing, database target assertions, connection, and application construction.

**Codex fix:** application/test URI validation is outside the connection catch. The test URI must name a separate `_test` database. Only recognized MongoDB network/server-selection unavailability becomes a sanitized suite skip. Authentication failures, malformed/unsafe configuration, unexpected connection errors, and application construction errors propagate and fail the test file.

**Regression coverage:** malformed configuration and unsafe target rejection before connecting; recognized network-unavailable classification; authentication/unexpected connection errors rethrown; application construction errors rethrown.

### Low severity — rate limiter state was shared between app instances

**Evidence supplied by Code0:** a module-level limiter shared the loopback IP counter across Supertest apps. Code0 reported two otherwise valid tests returned `429` after the shared limit was exhausted.

**Codex fix:** `authRouter` creates a limiter per application instance. Production defaults remain 10 attempts per 15 minutes. Tests can inject separate explicit limits without changing or disabling production security.

**Regression coverage:** the default production-configured limiter rejects attempt 11; separate app instances have independent counters; the auth test app uses an explicit test-only limit to prevent unrelated cross-test exhaustion.

### Additional frontend finding — overlapping development startup GETs

**Evidence supplied by Code0:** React StrictMode can replay mount effects; `AuthContext` and `HomePage` can consequently issue overlapping session and health requests.

**Codex fix:** health and `/auth/me` GETs now use single-flight promises that clear after settlement. Session generations invalidate in-flight restoration across login, registration, and logout so obsolete results are not reused. StrictMode remains enabled.

**Regression coverage:** focused tests confirm concurrent work is shared, requests clear after resolve/reject, and clearing an old request cannot replace newer work. Auth generation behavior remains additionally subject to browser verification.

## Accepted informational limitations

1. Duplicate registration continues to return `409 EMAIL_EXISTS`, which can reveal whether an email is registered. This tradeoff is retained as explicitly requested; registration behavior was not redesigned.
2. Logout clears cookies but cannot revoke a copied stateless JWT. The 15-minute expiry remains; no token/session database was added.

Incident-specific backend authorization remains a Phase 3 requirement. Frontend role checks alone do not authorize future backend incident requests.

## Environment and historical Code0 results

The supplied Code0 report records Node.js **v25.2.1**, npm **11.6.2**, usable `npm.cmd`, both local environment files present, and no secret values read. Code0 reported successful MongoDB handshakes to the `incidentdesk` and `incidentdesk_test` databases and confirmed the databases were distinct. Code0 also demonstrated bcrypt's 72-byte behavior.

Code0 ran **20 tests: 18 passed, 2 failed, 0 skipped**. Both failures returned `429` because of shared rate limiter state. Code0 reported ESLint and `git diff --check` passed. It did not run the production build or implement source fixes because the session was read-only. These are historical Code0 results.

## Codex implementation and verification results

Files changed for the review include authentication/CSRF services and controllers, auth middleware/routes, app dependency injection, the user repository/model, Incident model indexes, password validation, admin provisioning, frontend auth/API services and registration validation, and focused tests. No dependency was added or upgraded for these fixes.

For Codex's Phase 2B final verification attempt, the installed MongoDB executable was present at version **9.0.9**, but there was no running `mongod` process or listener on port 27017. Windows service status could not be queried because the session lacked Service Control Manager access; no service was modified. The configured `incidentdesk` and `incidentdesk_test` names were confirmed distinct without printing credentials or secrets. Mongoose handshake/ping attempts to both timed out with `MongooseServerSelectionError`.

Starting the installed executable non-elevated with its existing config failed before startup because the process could not open its configured Program Files log. ACL inspection showed Users have read/execute access to the data/log paths while Network Service and Administrators have full access. No data files were deleted or modified during this Codex check; no elevation or service modification was performed.

Codex's final `npm.cmd run test` attempt passed **25 tests with 0 failures**. The Mongoose integration suite was skipped at suite level, leaving **9 database-backed cases unexecuted**. The Node runner reports zero individual skipped tests because the suite skip is reported separately. No confirmed regression was found in the available non-database tests.

`npm.cmd run lint` passed with no warnings. `npm.cmd run build` passed with 1,784 modules transformed. `git diff --check` passed with exit 0; Git emitted a line-ending advisory for the existing modified `README.md` (LF will be replaced by CRLF on a future Git touch). The Vite client reported ready, but the available in-app browser timed out at localhost and its 127.0.0.1 tab closed; the existing Chrome window was minimized and could not be read through the available computer-use surface. No browser registration/login/session/logout or protected-route flow was verified in this activity.

## Independent developer automated verification

The developer independently executed `npm.cmd run test` in the local IncidentDesk workspace. The supplied terminal results report **34 total tests, 34 passed, 0 failed, 0 cancelled, 0 skipped, 0 todo; 1 suite; 5719.5203 ms**. All nine MongoDB-backed integration cases passed using the isolated `incidentdesk_test` database. Reported passing coverage includes database isolation, session-bound CSRF, JWT validation, bcrypt byte limits, role middleware, request deduplication, and the production-configured rate limiter rejecting attempt 11. These latest test results are attributed to independent developer terminal execution, not Code0 or Codex.

This establishes successful test-database-backed verification. No fresh Mongoose handshake to the application database `incidentdesk` was separately reported. Automated Phase 2B verification is complete. Browser checks and independent manual source-code inspection remain pending.

## Remaining limitations

- Codex's earlier final verification attempt was blocked by the stopped/unreachable local MongoDB process and restricted permissions on its configured Program Files data/log paths. The later developer-run suite passed against `incidentdesk_test`; it did not separately verify a fresh application-database handshake.
- Legacy version-1 bcrypt passwords retain the old 72-byte suffix behavior until a planned migration or user-initiated password change.
- Duplicate registration exposes `EMAIL_EXISTS` as accepted.
- A copied JWT is not revoked on logout and can remain valid until its short expiry.
- Incident endpoints and incident-specific backend authorization remain Phase 3 work.
- Browser verification and the developer's manual source-code review remain pending. Independent automated test execution is verified.

## Remaining independent verification checklist

- [ ] Developer manually reviews each Code0 finding and corresponding Codex fix.
- [ ] Verify browser registration, login, page refresh/session restoration, protected routes, logout, and error states.
- [ ] If an application-database handshake is required for acceptance, verify `incidentdesk` separately; the reported integration results establish `incidentdesk_test` use only.
- [ ] Confirm no existing application data or indexes were deleted or modified.

## Final submission evidence

The Phase 2 limitation bullets above are historical review-snapshot findings; incident endpoints and incident-specific authorization were implemented in Phase 3 and later by Codex. The developer independently reports a later complete local regression run of 102/102 passed, 0 failed or skipped, with all five MongoDB integration suites executed (8320.3747 ms); ESLint reported no errors and the production build succeeded with 1,807 modules. These later results supersede prior automated status for the current repository, while all earlier Code0/Codex/developer outcomes remain historical evidence. Code0 performed the read-only review and did not run this final suite; Codex implemented the corrections. Browser verification, manual source inspection, and a separate fresh application-database handshake remain unclaimed.
