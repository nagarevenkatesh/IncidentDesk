# Code0 Debugging, Optimization, and Repository Readiness Review

## Review attribution

The developer reports that Code0 completed a genuine read-only debugging, performance, security, and repository-readiness review with verdict **CHANGES REQUIRED**. Code0 reported zero critical findings, two high, one medium, two low, and two informational findings. It did not modify files or execute tests, builds, database queries, profiling, or browser verification. Codex made the corrections and ran the commands recorded below. Developer-run results are attributed separately.

The supplied findings are recorded as F-01 through F-07 below. No exact Code0 prompt, quote, source line references, or measurement is inferred.

## Findings and disposition

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F-01 | High | Project files were untracked. | Inventory completed. Application source, tests, docs, manifests, lockfile, and configuration are intended submission files but remain untracked. Only `README.md` is currently tracked. Codex did not stage anything; developer review and explicit approval remain required before staging. |
| F-02 | High | README and verification documentation were stale. | README was rewritten to describe implemented functionality and current limitations. Testing and AI usage records were updated with actual results and attribution. |
| F-03 | Medium | HTTP bind errors did not gate database connection and SLA monitor startup. | Fixed. HTTP listening is awaited before database/monitor initialization. Bind failure closes startup resources, skips database and monitor initialization, logs a sanitized port/error code, and sets a nonzero process exit status. |
| F-04 | Low | SLA monitor advanced its cursor before confirming notification persistence, delaying retries. | Fixed with one immediate retry per batch. Cursor advances after bounded attempts to permit later batches; cursor wrap revisits unsuccessful batches. Existing deduplication remains in place. |
| F-05 | Low | SLA monitor caps active administrator recipients at 100. | Existing bounded behavior retained and documented. Above 100 active admins, only the first sorted 100 selected by the query receive a given monitor notification. Bounded recipient pagination is a future option. |
| F-06 | Informational | MongoDB query efficiency is not measured. | Deferred. No speculative indexes were added. Representative explain plans and profiling remain pending. |
| F-07 | Informational | Incident-list requests have stale-response protection but do not abort superseded requests. | Existing stale-response guards retained. No correctness defect was established. Additional cancellation and browser verification are deferred; no route lazy-loading or memoization was added. |

## Startup lifecycle correction

`server/src/services/startupLifecycle.js` now awaits the HTTP server's `listening` event and rejects on a bind error before attempting MongoDB or the SLA monitor. On startup failure, `server/src/server.js` logs the configured port and sanitized error code, calls database cleanup, and sets `process.exitCode = 1`. The process does not switch ports. MongoDB connection failure after a successful bind remains nonfatal to HTTP liveness; readiness continues to report not ready. Existing signal-driven graceful shutdown remains in place.

The child-process regression test occupies a temporary port using a test-owned listener, starts the shared lifecycle helper in a child process, and confirms bounded nonzero exit, no database or monitor initialization, and cleanup. Other startup tests confirm HTTP stays live when MongoDB is unavailable and that successful listen precedes database and monitor initialization.

## SLA notification retry

The monitor consumes `sendBatch`'s boolean result. A batch receives at most two attempts total in one `runOnce` call (the original attempt plus one immediate retry), with the overlap guard held during those attempts. The cursor advances only after attempts complete, even if both fail, preventing an unhealthy incident batch from permanently starving later batches. A subsequent cursor wrap revisits it. Existing unique recipient/deduplication-key upserts allow retry after partial unordered bulk writes without duplicating already persisted events. This does not guarantee delivery, exactly-once behavior, or transactional consistency.

## Repository submission preflight

Inspection commands were read-only: `git status --short --branch`, `git ls-files`, `git ls-files --others --exclude-standard`, `.gitignore` review, manifest/lockfile review, and filename/existence checks that did not read local environment values.

Current branch: `code0/c-users-hp-code0-plans-incidentdesk-phase2-database-auth`, tracking `origin/code0/c-users-hp-code0-plans-incidentdesk-phase2-database-auth`.

Only `README.md` is in `git ls-files`. The root `.gitignore`, client/server application directories, docs, tests, ESLint config, root/workspace manifests, and root lockfile appear under untracked paths. This is the reported F-01 submission issue. No staging or Git history modification was performed.

### Intended submission inventory

- **Application source:** `client/src`, `client/index.html`, `client/vite.config.js`, and `server/src` plus the admin provisioning script under `server/scripts`.
- **Tests and docs:** `server/tests`, `docs/ARCHITECTURE.md`, `docs/TESTING.md`, `docs/AI_USAGE.md`, and Code0 review documents.
- **Configuration and lockfiles:** root `package.json`, `package-lock.json`, `eslint.config.js`, workspace package manifests, `.gitignore`, and `client/.env.example` / `server/.env.example`.
- **Local/generated exclusions:** root, client, and server `.env` files; `node_modules`; `client/dist`; coverage, logs, temporary files, and local database data. Existence of ignored local files was checked without opening their contents.
- **Unexpected files requiring review:** no extra unexpected filename was identified in the current status inventory. The main review item is that all intended files other than README remain untracked and must be reviewed before later authorized staging.

The `.gitignore` rules exclude `node_modules/`, both build output folders, coverage, logs, `.env` and `.env.*` while preserving `.env.example`, local `data/` and `db/`, PID, temporary, and OS metadata files. `git check-ignore` confirmed the existing local environment files and `node_modules`/client build output are ignored. No secret values were printed.

## Verification evidence

The developer's **pre-Phase-6B.1** baseline was 90 passed, 0 failed, 0 skipped, five MongoDB suites and 29 database-backed tests, duration 10173.1873 ms. It is not verification of these changes.

The first Codex verification run had a test-only assertion mismatch against the actual sanitized bind-error text. Codex corrected that assertion and removed an unused test import. The final focused startup and SLA command passed **14/14, 0 failed, 0 skipped; 2183.0709 ms**, including occupied-port startup failure, successful startup ordering, MongoDB-unavailable liveness, transient notification retry, persistent-failure batch progression, overlap behavior, and service recovery. The final full `npm.cmd test` result was **66 passed, 0 failed, 0 cancelled, 0 individually skipped, 0 todo; 5 suites; 8846.6709 ms**. All five MongoDB integration suites were skipped at suite level because MongoDB was unreachable; no database-backed test is claimed as passed. `npm.cmd run lint` and `npm.cmd run build` passed; build transformed 1,798 modules (CSS 62.72 kB, JavaScript 411.41 kB). `git diff --check` passed with Git's README LF-to-CRLF working-copy notice. These are Codex-executed results, not Code0 or developer results.

Code0 performed no tests or performance/database/browser measurements. The developer's 90/90 result is pre-change only. Browser verification, fresh MongoDB-backed integration verification, and query-plan measurement remain outstanding. The final `git status --short --branch` showed the existing branch tracking its matching origin branch, with `README.md` modified and `.gitignore`, `client/`, `docs/`, `eslint.config.js`, `package-lock.json`, `package.json`, and `server/` untracked. No files were staged; `git diff --check` does not inspect untracked file contents.

## Final independent verification supplied for Activity 5

The developer later independently reported **95/95 tests passed**, with all five MongoDB integration suites and 29 database-backed tests executed (9523.5018 ms), and specifically reported all five startup/SLA reliability tests passing. This is the final independent developer test evidence supplied for the Activity 5 corrective work and supersedes the 90/90 pre-change baseline. It is not Code0 or Codex execution. It verifies automated startup/SLA and database integration behavior as represented in that test run, but not actual browser access, role workflows, responsive rendering, browser console/network behavior, or query plans. In the later Phase 6C.1 environment attempt, MongoDB was unavailable and localhost requests timed out, so no fresh handshake or browser confirmation was obtained. See [BROWSER_VERIFICATION.md](BROWSER_VERIFICATION.md) for exact evidence and pending checks.

## Final submission evidence

The developer subsequently reported the pre-migration **102/102 passed** result, all five MongoDB integration suites, ESLint without errors, and a successful production build. After the legacy `reference_1` migration, the developer reported **113/113 passed**, 0 skipped, with all five MongoDB integration suites executed (10570.1435 ms), ESLint without errors, and a successful Vite 7.3.8 build (1,807 modules, 3.79 seconds). This is independent developer terminal evidence; Code0 did not execute the final verification. Browser verification, manual source review, and MongoDB query-plan measurement remain pending. See `docs/TESTING.md` for build asset sizes and the migration result.
