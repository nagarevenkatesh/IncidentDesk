# IncidentDesk

**A role-aware IT incident management platform built using the MERN stack.**

IncidentDesk is a full-stack application for reporting, assigning, tracking, and resolving IT incidents. It was developed as part of the Software Developer Intern assessment for Frigga Cloud Labs.

## Problem Statement

IT support teams often rely on emails, spreadsheets, and informal communication to manage technical incidents. These approaches can lead to unclear ownership, delayed resolutions, scattered communication, and difficulty tracking service-level commitments.

## Solution

IncidentDesk provides a centralized workspace where users can report incidents, administrators can assign responsibilities, and technicians can manage incidents throughout their resolution lifecycle.

The platform combines role-based access control, incident tracking, SLA monitoring, notifications, collaboration, and analytical dashboards in a single application.

## Key Features

- Secure user registration, authentication, and session management.
- Role-based access control for Reporters, Technicians, and Administrators.
- End-to-end incident creation, assignment, tracking, resolution, and closure.
- Incident search, filtering, sorting, and pagination.
- Priority-based SLA monitoring and deadline tracking.
- Role-specific dashboards and analytics.
- Public comments and internal staff notes.
- Chronological incident activity history.
- Persistent in-app notifications.
- Administrator user and role management.
- Authorized CSV export with formula-injection protection.
- Profile management and password changes.
- Light, dark, and system appearance preferences.
- Responsive user interface with loading, empty, and error states.
- Optimistic concurrency protection against conflicting incident updates.

## User Roles

| Role | Responsibilities |
| --- | --- |
| Reporter | Report incidents, track their progress, update permitted incident information, participate in public discussions, and view personal dashboard analytics. |
| Technician | View assigned incidents, start work, provide resolution notes, resolve incidents, and participate in authorized internal discussions. |
| Administrator | Manage users, assign incidents, oversee incident lifecycles, close resolved incidents, and monitor organizational performance. |

Public registration creates a Reporter account. Administrator and Technician privileges are controlled through protected backend operations.

Frontend route guards improve navigation, while backend authorization remains authoritative.

## Incident Lifecycle

```mermaid
flowchart LR
    A[Reported] --> B[Assigned]
    B --> C[In Progress]
    C --> D[Resolved]
    D --> E[Closed]
```

- **Reported:** A user creates an incident.
- **Assigned:** An administrator assigns an active technician.
- **In Progress:** The assigned technician begins working on the incident.
- **Resolved:** The technician provides resolution notes and marks the incident as resolved.
- **Closed:** An administrator reviews and closes the resolved incident.

Closed incidents are read-only. Incident updates use version-based concurrency checks to prevent conflicting changes.

## SLA Management

IncidentDesk uses priority-based resolution targets.

| Priority | Resolution Target |
| --- | --- |
| Critical | 4 hours |
| High | 24 hours |
| Medium | 48 hours |
| Low | 72 hours |

SLA deadlines are calculated using elapsed calendar hours and UTC timestamps.

- **On Track:** The incident is within its resolution target.
- **At Risk:** At most 25% of the resolution time remains.
- **Breached:** The resolution deadline has passed.
- **Met:** The incident was resolved within its target.
- **Missed:** The incident was resolved after its target.

Assignment and status changes do not reset the SLA clock. The application includes an in-process SLA monitor and persistent notifications.

These targets are configurable application policy decisions, not externally certified service-level commitments.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite, Tailwind CSS v4 |
| Routing | React Router |
| HTTP Client | Axios |
| Icons | Lucide React |
| Backend | Node.js, Express 5 |
| Database | MongoDB |
| ODM | Mongoose |
| Validation | Zod |
| Authentication | JWT, HTTP-only cookies, bcrypt |
| Security | Helmet, CORS, CSRF protection, rate limiting |
| Testing | Node.js Test Runner, Supertest |
| Code Quality | ESLint |
| Version Control | Git, GitHub |
| AI Development Tools | Code0, Codex |

## System Architecture

```mermaid
flowchart LR
    Browser[React Frontend] -->|Axios REST API| API[Express Backend]
    API --> Middleware[Authentication and Validation]
    Middleware --> Controllers[Controllers]
    Controllers --> Services[Business Logic]
    Services --> Models[Mongoose Models]
    Models --> Database[(MongoDB)]
    Services --> Monitoring[SLA Monitor]
    Services --> Notifications[Notification Service]
    Monitoring --> Notifications
    Notifications --> Database
```

The application follows a modular client-server architecture.

The React frontend communicates with the Express backend through versioned REST APIs. Controllers and services manage business logic, while Mongoose handles database operations.

Authentication, authorization, validation, and error handling are enforced on the backend.

For additional technical details, see [Architecture Documentation](docs/ARCHITECTURE.md).

## Repository Structure

```text
IncidentDesk/
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── features/
│   │   ├── layouts/
│   │   ├── pages/
│   │   └── services/
│   └── .env.example
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   └── services/
│   ├── scripts/
│   ├── tests/
│   └── .env.example
│
├── docs/
│   ├── screenshots/
│   ├── ARCHITECTURE.md
│   ├── AI_USAGE.md
│   └── Code0 activity reports
│
├── .gitignore
├── eslint.config.js
├── package.json
├── package-lock.json
└── README.md
```

The frontend and backend are managed using npm workspaces with a shared dependency lockfile.

## Getting Started

### Prerequisites

Ensure the following software is installed:

- Node.js 20.19+ or 22.12+; a supported Node.js LTS version is recommended.
- npm 10 or later.
- MongoDB Community Server.
- Git.

No paid cloud services are required to run the application locally.

### 1. Clone the Repository

```bash
git clone https://github.com/nagarevenkatesh/IncidentDesk.git
cd IncidentDesk
```

### 2. Install Dependencies

From the project root:

```bash
npm install
```

This installs dependencies for both frontend and backend workspaces.

### 3. Configure Environment Variables

Create local environment files using the provided examples.

**Windows PowerShell:**

```powershell
if (!(Test-Path 'server/.env')) {
    Copy-Item 'server/.env.example' 'server/.env'
}

if (!(Test-Path 'client/.env')) {
    Copy-Item 'client/.env.example' 'client/.env'
}
```

**Linux or macOS:**

```bash
cp -n server/.env.example server/.env
cp -n client/.env.example client/.env
```

Configure the following variables in `server/.env`:

| Variable | Example / Description |
| --- | --- |
| NODE_ENV | development |
| PORT | 5000 |
| CLIENT_ORIGIN | http://localhost:5173 |
| MONGODB_URI | mongodb://127.0.0.1:27017/incidentdesk |
| MONGODB_TEST_URI | mongodb://127.0.0.1:27017/incidentdesk_test |
| JWT_SECRET | Generate a secure random secret |
| CSRF_SECRET | Generate a separate secure random secret |
| JWT_EXPIRES_IN | 15m |
| BCRYPT_ROUNDS | 12 |

Generate secure random secrets using:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Run the command separately for each secret and configure the generated values in the server environment file.

Configure `client/.env`:

```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
```

Never commit actual environment files, passwords, tokens, or signing secrets.

### 4. Start MongoDB

Ensure MongoDB is running locally.

On Windows, check the MongoDB service:

```powershell
Get-Service MongoDB
```

If the service is stopped, start it using an elevated PowerShell terminal:

```powershell
Start-Service MongoDB
```

Alternatively, start MongoDB using the installed `mongod` executable and a writable data directory.

### 5. Create the Initial Administrator

The application does not automatically create administrator accounts.

Run the provisioning command:

```bash
npm run provision:admin --workspace server -- --name "Administrator" --email "admin@example.com"
```

Enter a secure password when prompted.

The password is not displayed in the terminal. The provisioning command refuses to replace an existing account.

### 6. Start the Application

From the project root:

```bash
npm run dev
```

| Service | URL |
| --- | --- |
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:5000/api/v1 |
| API Health | http://localhost:5000/api/v1/health |
| Database Readiness | http://localhost:5000/api/v1/ready |

Open `http://localhost:5173` in your browser.

The frontend and backend can also be started independently:

```bash
npm run dev:client
npm run dev:server
```

## Example Application Workflow

1. Register a Reporter account.
2. Sign in as the Reporter and create an incident.
3. Sign in as the Administrator.
4. Use administrator user management to configure an active Technician account.
5. Assign the reported incident to the Technician.
6. Sign in as the Technician and start working on the incident.
7. Add public comments or authorized internal notes.
8. Provide resolution notes and resolve the incident.
9. Sign in as the Administrator and close the resolved incident.
10. Review incident history, notifications, and dashboard analytics.

## API Overview

All application endpoints are prefixed with `/api/v1`.

| Module | Endpoint | Description |
| --- | --- | --- |
| Health | GET /health | API liveness |
| Readiness | GET /ready | Database readiness |
| Authentication | /auth | Registration, login, logout, sessions, CSRF, profile and password |
| Incidents | GET /incidents | List authorized incidents |
| Incidents | POST /incidents | Create an incident |
| Incidents | GET /incidents/:id | Retrieve incident details |
| Incidents | PATCH /incidents/:id | Update permitted incident information |
| Assignment | PATCH /incidents/:id/assign | Assign a technician |
| Lifecycle | PATCH /incidents/:id/status | Update incident status |
| Comments | GET /incidents/:id/comments | Retrieve authorized comments |
| Comments | POST /incidents/:id/comments | Add a comment or internal note |
| Activity | GET /incidents/:id/activity | Retrieve incident activity |
| Export | GET /incidents/export | Export authorized incident data |
| Dashboard | GET /dashboard | Retrieve role-scoped analytics |
| Users | /users | Administrator user management |
| Notifications | /notifications | Retrieve and manage owned notifications |

API requests are validated, and protected operations enforce authentication, authorization, ownership, and assignment rules.

See [Architecture Documentation](docs/ARCHITECTURE.md) for additional implementation details.

## Security and Data Integrity

IncidentDesk implements multiple application-level security controls:

- Password hashing using bcrypt.
- Short-lived JWT authentication using HTTP-only cookies.
- Session-bound signed CSRF protection.
- Backend role-based authorization.
- Incident ownership and assignment validation.
- Active-account verification.
- Authentication rate limiting.
- Request validation using Zod.
- Security headers using Helmet.
- Explicit credentialed CORS configuration.
- Sanitized API error responses.
- CSV formula-injection protection.
- Unique incident reference numbers.
- Optimistic concurrency for incident updates.
- Session invalidation following password changes.
- Environment-based secret management.

Security-sensitive operations are validated on the backend rather than relying exclusively on frontend restrictions.

These controls are application-level protections and do not represent an independent penetration test or production security certification.

## Testing and Verification

The application was verified using automated unit tests, API tests, and MongoDB integration tests.

| Verification | Result |
| --- | --- |
| Total automated tests | 113 |
| Passed | 113 |
| Failed | 0 |
| Skipped | 0 |
| MongoDB integration suites | 5/5 passed |
| ESLint | Passed |
| Production build | Passed |

The latest developer-executed automated verification completed with all five MongoDB integration suites running successfully.

The production build completed using Vite 7.3.8 with 1,807 modules transformed.

### Test Coverage Areas

- Authentication and session management.
- Role-based access control.
- Password and profile management.
- Incident creation and reference uniqueness.
- Assignment and lifecycle transitions.
- Concurrent incident updates.
- Public and internal discussion permissions.
- Dashboard aggregation and ownership isolation.
- SLA calculations and monitoring.
- Notification persistence and deduplication.
- CSV export and input safety.
- Database integrity and legacy-index migration.
- Server startup and error handling.

### Run Automated Tests

```bash
npm test
```

MongoDB must be running to execute the database-backed integration suites.

Tests use isolated test database namespaces rather than the application database.

### Run Code Quality Checks

```bash
npm run lint
```

### Create a Production Build

```bash
npm run build
```

The results above describe the recorded local verification run. Comprehensive manual browser and cross-device verification remains pending.

## AI-Assisted Development Experience

AI-assisted development was used to support architecture understanding, implementation, security analysis, debugging, and testing.

Code0 was used for structured read-only analysis and technical recommendations. Codex was used to implement application features, automated tests, focused fixes, and documentation.

The developer independently executed the local test suite, lint checks, production build, and database migration verification.

This approach combined AI-generated recommendations with implementation review and actual execution evidence rather than relying solely on generated code.

### Code0 Development Activities

#### 1. Architecture Analysis

Code0 analyzed the application structure, authentication flow, API organization, database models, and service boundaries.

The review helped identify architectural improvements and opportunities to reduce unnecessary operations.

[View Architecture Analysis](docs/CODE0_ARCHITECTURE_REVIEW.md)

#### 2. Security Review

Code0 reviewed authentication, CSRF protection, password handling, rate limiting, and database access patterns.

The recommendations supported improvements to session-bound CSRF protection, password validation, and authentication-related testing.

[View Security Review](docs/CODE0_SECURITY_REVIEW.md)

#### 3. Feature Enhancement

Code0 analyzed the design of incident collaboration through public comments and internal staff notes.

The recommendations helped define authorization rules, comment visibility, reassignment behavior, and pagination.

[View Feature Enhancement](docs/CODE0_FEATURE_ENHANCEMENT.md)

#### 4. Test Coverage Assessment

Code0 reviewed existing tests and identified additional scenarios involving concurrent updates, authorization changes, SLA monitoring, error handling, and database integrity.

The recommended backend scenarios were implemented and included in subsequent automated verification.

[View Test Coverage Assessment](docs/CODE0_TEST_COVERAGE_REVIEW.md)

#### 5. Debugging and Optimization

Code0 reviewed application startup, SLA monitoring behavior, documentation, and repository readiness.

The recommendations supported improvements to startup error handling, bounded notification retries, and final submission preparation.

[View Debugging and Optimization](docs/CODE0_DEBUGGING_OPTIMIZATION.md)

Additional information about AI tool usage and attribution is available in [AI Usage Documentation](docs/AI_USAGE.md).

## Application Screenshots

### Registration

![IncidentDesk Registration](docs/screenshots/registration.png)

### Sign In

![IncidentDesk Sign In](docs/screenshots/sign-in.png)

### Reporter Dashboard

![Reporter Dashboard](docs/screenshots/reporter-dashboard.png)

### Technician Dashboard

![Technician Dashboard](docs/screenshots/technician-dashboard.png)

### Administrator Dashboard

![Administrator Dashboard](docs/screenshots/admin-dashboard.png)

## Known Limitations

- The application is designed for local execution and has not been deployed to a production cloud environment.
- SLA monitoring operates while the backend server is running.
- Notifications are currently delivered within the application rather than through email or SMS.
- Incident updates, activity records, and notifications are separate database operations; full transactional consistency across these operations is not guaranteed.
- CSV exports are limited to 5,000 records per request.
- Administrator user listings are bounded to 100 records.
- Generated integration-test database namespaces and indexes can accumulate during repeated local testing.
- Comprehensive manual browser and cross-device verification, production load testing, and independent security testing remain pending.

## Future Enhancements

Potential improvements include:

- Email and SMS notification integration.
- Incident attachments and supporting documents.
- Configurable SLA policies and business-hour calendars.
- Advanced reporting and analytics.
- Background job processing with persistent queues.
- Real-time updates using WebSockets.
- Expanded frontend automated testing.
- Production deployment with monitoring and observability.

These enhancements are not required to run the current application.

## Developer

**Venkatesh Nagare**

Developed as part of the Software Developer Intern assessment for Frigga Cloud Labs.

GitHub: [nagarevenkatesh](https://github.com/nagarevenkatesh)

Repository: [IncidentDesk](https://github.com/nagarevenkatesh/IncidentDesk)
