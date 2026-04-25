# Nest Auth Swagger Starter

A NestJS starter project featuring a fully documented authentication module with automated Swagger documentation, Prisma persistence, and role-based access control.

## Features

- JWT-based authentication with register, login, and profile endpoints
- Swagger UI available at `/docs` with bearer auth configured
- Validation pipeline, global interceptors, and helmet security middleware
- Prisma ORM with PostgreSQL support and automated migrations
- Role-based access control (RBAC) with superadmin bootstrap and guarded admin endpoints
- End-to-end test covering registration, login, profile fetch, and profile updates
- Password reset flow with secure one-time tokens and transactional email support
- Email verification flow with tokenized confirmation and resend support
- Trip management module with seat-maps and round-trip pairing support
- Booking domain with seat-level reservations, availability enforcement, and cancellable holds
- Booking document uploads with secure storage, metadata tracking, and download endpoints
- Booking invoices with automatic line-item breakdowns, configurable tax rates, and due-date management
- Paymob card payments with hosted iframe redirects, webhook reconciliation, and booking status updates
- Booking status timeline with automated payment transitions, admin review workflow, and email notifications
- Offline agency workflow with dedicated role-based access, manual payment tracking, and supervisor confirmation
- Operations analytics dashboards exposing booking, payment, and invoicing trends for superadmins
- Performance KPIs with route leaderboards, confirmation rates, and payment success ratios
- Agency leaderboard analytics highlighting top-performing partners and revenue impact
- Forecasting endpoint projecting near-term bookings and revenue for capacity planning

## Getting Started

### Prerequisites

- Node.js 18+
- npm 9+

### Installation

```bash
npm install
```

### Environment

Copy `.env.example` to `.env` and adjust values as needed. At minimum set:

- `DATABASE_URL` / `DIRECT_URL` for your PostgreSQL instance
- `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, and `SUPERADMIN_NAME` for the bootstrap account
- `SUPPORT_EMAIL` (and optional `SMTP_*` settings) to send transactional emails
- `PASSWORD_RESET_URL` (frontend link) and optional `PASSWORD_RESET_TTL_MINUTES`
- `EMAIL_VERIFICATION_URL` to build verification links and optional `EMAIL_VERIFICATION_TTL_HOURS` (default 48)
- `BOOKING_PORTAL_BASE_URL` to generate deep links in booking confirmation emails
- `OPERATIONS_EMAIL` to route offline agency booking alerts to the ops desk (defaults to `SUPPORT_EMAIL` when omitted)
- Optional: `UPLOADS_ROOT` to customize where booking documents are persisted (defaults to `./uploads`).
- Optional retry tuning for transactional email: `EMAIL_MAX_RETRIES` (default 2), `EMAIL_RETRY_MIN_DELAY_MS` (default 250), and `EMAIL_RETRY_MAX_DELAY_MS` (default 2000).
- Paymob settings: `PAYMOB_API_KEY`, `PAYMOB_HMAC` (or `PAYMOB_HMAC_SECRET` for legacy setups), `PAYMOB_INTEGRATION_ID`, `PAYMOB_IFRAME_ID`, and optional `PAYMOB_API_BASE` (defaults to Paymob production).

The superadmin is seeded (or promoted) automatically on application startup if the credentials are provided.

### Database & Prisma

```bash
npm run prisma:generate
npm run prisma:migrate -- --name init
npm run db:seed
```

Use `npm run prisma:studio` to inspect data visually once the database is running.

### Seeded Reference Data

Run `npm run db:seed` (or `npx prisma db seed`) to populate flights, seat maps, bookings, payments, and invoices that support booking flows and webhook simulations. The seeder is idempotent: it resets booking-related tables, recreates sample trips with paired return legs, and provisions reference accounts for traveler, agency, and supervisor scenarios without touching the authentication module.

### Development

```bash
npm run start:dev
```

Swagger UI will be available at [http://localhost:3000/api/v1/docs](http://localhost:3000/api/v1/docs).

### Deployment (Render free tier)

When deploying to Render's free web service tier, configure the service with the following commands to avoid TypeScript runtime compilation and keep memory usage within the 512 MB limit:

- **Build Command**: `npm install && npm run build`
- **Start Command**: `npm run start:render`

The `start:render` script runs the precompiled bundle with a capped Node heap so the process remains healthy even under the tighter memory quota. Render automatically provides the `PORT` environment variable, which the application already respects; no additional port configuration is required.

### Testing

```bash
npm test
npm run test:e2e
```

### End-to-end traveler journey

The full customer flow from account creation to paid booking is covered by the following sequence of endpoints:

1. **Register** – call `POST /api/v1/auth/register` with name, email, and password. The response includes a JWT access token.
2. **Authenticate** – either reuse the registration token or call `POST /api/v1/auth/login` to obtain a fresh JWT, then supply it as a bearer token for the remaining steps.
3. **Browse trips** – use `GET /api/v1/trips` (or `GET /api/v1/trips/{id}` for details) to pick an itinerary. Trip responses include the seat map with `id`, `seatNumber`, `seatClass`, and pricing information.
4. **Reserve seats** – submit `POST /api/v1/bookings` with the chosen `tripId` and `seatIds`. This locks the seats, emits a `PENDING_PAYMENT` status history entry, and returns a booking reference code plus the current seat allocation.
5. **Initiate payment** – call `POST /api/v1/bookings/{bookingId}/payments/intent` with optional billing overrides. The service talks to Paymob using the configured environment variables, then returns an iframe URL and payment key for the frontend to present to the traveler.
6. **Complete checkout** – the traveler is redirected to the Paymob iframe. On success, Paymob calls `POST /api/v1/payments/paymob/webhook`; the webhook handler verifies the `hmac` header against `PAYMOB_HMAC`, updates the internal payment record, and transitions the booking to `PAYMENT_SUBMITTED` with a system-generated status history note.
7. **Track booking** – clients can poll `GET /api/v1/bookings/{bookingId}` or `GET /api/v1/bookings/{bookingId}/status-history` to confirm the latest status. Admins can advance the booking to `ADMIN_REVIEW`/`CONFIRMED`/`REJECTED`, while the traveler retains the ability to cancel before confirmation via `PATCH /api/v1/bookings/{bookingId}/cancel`.

Every stage is covered by automated E2E tests (`test/app.e2e-spec.ts`), ensuring the flow remains smooth as the codebase evolves.

### Linting & Formatting

```bash
npm run lint
npm run format
```

## API Overview

> Base path: `/api/v1`

| Method | Path                             | Description                                   |
| ------ | -------------------------------- | --------------------------------------------- |
| POST   | `/api/v1/auth/register`          | Register a new user (role defaults to `USER`) |
| POST   | `/api/v1/auth/login`             | Login and receive JWT token                   |
| GET    | `/api/v1/auth/profile`           | Fetch authenticated profile                   |
| PATCH  | `/api/v1/users/profile`          | Update the authenticated user's profile       |
| GET    | `/api/v1/users`                  | List users (requires `SUPERADMIN` role)       |
| POST   | `/api/v1/users/agencies`         | Create an agency account (requires `SUPERADMIN`) |
| POST   | `/api/v1/auth/forgot-password`   | Request a password reset link (email based)   |
| POST   | `/api/v1/auth/reset-password`    | Complete password reset with provided token   |
| POST   | `/api/v1/auth/verify-email`      | Verify an email address using a token         |
| POST   | `/api/v1/auth/resend-verification` | Resend verification instructions if pending   |
| GET    | `/api/v1/trips`                  | List published trips (public)                 |
| GET    | `/api/v1/trips/{id}`             | Retrieve a specific trip (public)             |
| POST   | `/api/v1/trips`                  | Create a new trip (requires `SUPERADMIN`)     |
| PATCH  | `/api/v1/trips/{id}`             | Edit an existing trip (requires `SUPERADMIN`) |
| POST   | `/api/v1/bookings`               | Reserve seats on a trip (authenticated user)  |
| GET    | `/api/v1/bookings`               | List bookings (own bookings or all for admins) |
| GET    | `/api/v1/bookings/{id}`          | Retrieve a booking (owner or admin)           |
| GET    | `/api/v1/bookings/{id}/status-history` | View chronological status changes for a booking |
| PATCH  | `/api/v1/bookings/{id}/status`   | Superadmin-only manual status transition with notes |
| PATCH  | `/api/v1/bookings/{id}/cancel`   | Cancel a pending booking and release seats    |
| POST   | `/api/v1/bookings/{id}/documents` | Upload a supporting document (authenticated owner/admin) |
| GET    | `/api/v1/bookings/{id}/documents` | List documents for a booking (owner/admin)    |
| GET    | `/api/v1/bookings/{id}/documents/{documentId}` | Fetch document metadata |
| GET    | `/api/v1/bookings/{id}/documents/{documentId}/download` | Download the stored artifact |
| DELETE | `/api/v1/bookings/{id}/documents/{documentId}` | Remove an uploaded document |
| POST   | `/api/v1/bookings/{id}/invoices` | Generate an invoice for a booking (owner/admin) |
| GET    | `/api/v1/bookings/{id}/invoices` | List invoices for a booking (owner/admin)     |
| GET    | `/api/v1/bookings/{id}/invoices/{invoiceId}` | Retrieve invoice details (owner/admin) |
| POST   | `/api/v1/bookings/{id}/payments/intent` | Initiate a Paymob payment session (owner/admin) |
| GET    | `/api/v1/bookings/{id}/payments` | Enumerate payment attempts for a booking (owner/admin) |
| POST   | `/api/v1/payments/paymob/webhook` | Paymob webhook callback (public)              |
| GET    | `/api/v1/accounting/payments`     | Paginated ledger of all provider payments (requires `SUPERADMIN`) |
| GET    | `/api/v1/accounting/payments/provider/paymob` | Fetch Paymob transaction feed for reconciliation (requires `SUPERADMIN`) |
| GET    | `/api/v1/accounting/payments/{paymentId}` | Inspect a payment with raw provider payload (requires `SUPERADMIN`) |
| GET    | `/api/v1/analytics/overview`        | Booking and revenue trends dashboard (requires `SUPERADMIN`) |
| GET    | `/api/v1/analytics/operations`      | Operations backlog snapshot (requires `SUPERADMIN`) |
| GET    | `/api/v1/analytics/performance`     | Performance KPIs and top routes (requires `SUPERADMIN`) |
| GET    | `/api/v1/analytics/agencies`        | Agency leaderboard metrics (requires `SUPERADMIN`) |
| GET    | `/api/v1/analytics/forecast`        | Booking and revenue forecast (requires `SUPERADMIN`) |

### Password reset flow

1. Frontend calls `POST /api/v1/auth/forgot-password` with `{ email }`. The API always responds `200` with a generic message to avoid account enumeration.
2. When SMTP is configured the API sends an email from `SUPPORT_EMAIL` containing the reset link. Without SMTP it logs the link to the server console for manual testing.
3. The link points to the frontend `PASSWORD_RESET_URL` with `token` and `email` query params. Submit those to `POST /api/v1/auth/reset-password` together with the chosen `newPassword`.
4. Tokens are single-use, expire after `PASSWORD_RESET_TTL_MINUTES`, and trigger a forced logout since the old password no longer works.

### Trips module

- `POST /api/v1/trips` (admin): accepts `airlineName`, `direction` (`OUTBOUND`\|`RETURN`), `origin`, `destination`, separate departure/arrival `date` (supports `DD-MM-YYYY` or `YYYY-MM-DD`) and `time` (`HH:mm`) fields, `basePrice`, `currency`, `totalSeats`, and an optional `returnTrip` schedule block that auto-creates the reverse itinerary. You can still provide an optional `seats` array describing each seat (`seatNumber`, `seatClass`, `position`, `isAvailable`, `extraLegroom`, `priceAdjustment`, `seatPrice`).
- `PATCH /api/v1/trips/{id}` (admin): allows updating core trip data, swapping the seat map, and supplying a `returnTrip` schedule to create or reschedule the linked return leg while recalculating availability safeguards automatically.
- Seat-level pricing is supported: set `seatPrice` to define an absolute fare for that seat, or rely on `basePrice + priceAdjustment` for relative pricing. Responses include both the stored values and an `effectivePrice` to present to customers.
- `GET /api/v1/trips` now supports rich catalogue search with query parameters such as `from`/`to` (origin & destination), `departureFrom`/`departureTo`, `arrivalFrom`/`arrivalTo`, `airline`, `direction`, `minPrice`/`maxPrice`, and `minAvailableSeats`, plus `limit`/`offset` pagination controls.
- The service validates chronology, enforces different origin/destination, and makes sure provided seat maps line up with `totalSeats`.
- Seat inventory is persisted alongside trips so downstream booking logic can reserve seats and update availability per seat or per trip.
- `GET /api/v1/trips` and `GET /api/v1/trips/{id}` are public endpoints enabling mobile/web clients to fetch itineraries without authentication.

All endpoints are automatically documented in Swagger, including request/response schemas.

### Bookings module

- Bookings lock selected seats immediately, decrementing `availableSeats` on the associated trip and marking individual seats as unavailable until the booking is cancelled or later confirmed.
- Agency bookings set the channel to `AGENCY_PORTAL`, capture traveler contact information, skip online payments, and immediately enter `ADMIN_REVIEW` so supervisors can validate receipts before confirmation.
- Supported status flow: `PENDING_PAYMENT` → `PAYMENT_SUBMITTED` (automated on successful Paymob webhook) → `ADMIN_REVIEW` → (`CONFIRMED` \\| `REJECTED`), with both travelers and superadmins able to cancel while the booking is pending.
- Responses include a booking reference code, seat-level pricing breakdown, and a trip summary to simplify client rendering.
- Every booking maintains a status history timeline capturing trigger (user/admin/system), notes, and timestamps. The timeline is exposed via `/api/v1/bookings/{id}/status-history` and is appended automatically for payment, cancellation, and admin actions.
- Superadmins can transition bookings manually via `/api/v1/bookings/{id}/status`, supplying a required note that is stored alongside the history entry and emailed to the traveler.
- Users can view and cancel their own bookings; superadmins can enumerate all bookings and manage cancellations platform-wide. Offline agencies may only cancel while a booking is awaiting supervisor review.
- The new Prisma models (`Booking`, `BookingSeat`) keep an audit-friendly history of which seats were reserved at which prices for invoicing stages that will follow in subsequent milestones.

### Booking documents module

- Upload endpoints accept multipart form-data with a `file` payload, document `type`, and optional `description`. Files are stored beneath `UPLOADS_ROOT/booking-documents/<bookingId>/...` with sanitized filenames.
- Metadata is persisted via the `BookingDocument` table capturing uploader, size, mime type, and storage key.
- Download, list, and delete endpoints are protected so only booking owners or superadmins can interact with the assets.
- Storage is abstracted through `StorageService`, making it straightforward to swap in S3, GCS, or other providers later.
- Upload size is capped at 10 MB per document by default; adjust `BookingDocumentsService.MAX_FILE_SIZE_BYTES` if needed.

### Invoicing module

- Each booking can generate a single active invoice capturing the seat-level breakdown and optional free-form notes for travelers.
- Tax can be applied per-request using a percentage rate; totals are rounded to two decimals and stored alongside the invoice.
- Line items mirror the seats reserved on the booking, providing clarity for upcoming payment and reconciliation steps.
- Invoices are exposed via Swagger with dedicated endpoints to create, list, and retrieve invoice records for owners and superadmins.

### Payments module

- Integrates with Paymob to create hosted iframe payment sessions and store provider order identifiers for reconciliation.
- Payment intents are keyed to bookings, track status transitions (pending, success, failure), and surface the iframe redirect URL to clients.
- Paymob webhooks are verified via HMAC, automatically transition pending bookings to `PAYMENT_SUBMITTED`, and append a system status history entry so duplicates become idempotent.
- Successful webhooks trigger a traveler confirmation email summarizing the trip, passenger count, amount paid, and a deep link back to the booking using `BOOKING_PORTAL_BASE_URL`.
- Historical payment attempts can be fetched per booking to aid support teams during manual follow-ups or dispute resolution.
- Supervisors can use the new `/api/v1/accounting/payments` endpoints to audit every Paymob payment, drill into the raw provider payload, and pull the live transaction feed directly from Paymob for end-of-day reconciliation.
- Offline bookings captured by agencies bypass Paymob, staying in `ADMIN_REVIEW` until supervisors confirm in-person payments.

### Agency offline booking workflow

1. A superadmin provisions an agency login via `POST /api/v1/users/agencies`, sharing the temporary password with the office.
2. The agency authenticates and submits `POST /api/v1/bookings` with traveler contact details, voucher references, and seat selections. These bookings are flagged as `AGENCY_PORTAL` and held in `ADMIN_REVIEW` immediately.
3. Supervisors inspect documents, confirm cashier receipts, and promote the booking to `CONFIRMED` (or `REJECTED`/`CANCELLED`) using `PATCH /api/v1/bookings/{id}/status`.
4. Agencies can monitor or cancel their pending offline bookings until supervisors confirm them, keeping field offices and headquarters aligned on seat usage and cash collections. Once approved, agencies are instructed to contact support for adjustments while operations receives an automated alert for traceability.

### Monitoring & health checks

- `GET /api/v1/health` performs a lightweight heartbeat call that verifies database connectivity and storage availability. Wire this into uptime monitors or load balancer health probes to automatically detect infrastructure issues.
- `GET /api/v1/monitoring/metrics` exposes Prometheus-compatible metrics (bookings, email dispatch, background job timings). The endpoint is unauthenticated and returns `text/plain` suitable for scraping.

## Next Steps

- Trip inventory sourced from partner airlines via Trips module
- Integrate refresh tokens for improved security
- ✅ Add email verification to complement existing password reset flow
- Expand RBAC to include granular permissions per route or resource
- Build automated reconciliation jobs for Paymob payments and invoice settlements
- Harden operational monitoring and background processing for payments (Step 6: observability, retries, reconciliation dashboards)

