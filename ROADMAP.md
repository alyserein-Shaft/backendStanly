# Trip Brokering Platform – Build Roadmap

| Step | Status | Area | Goal | Key Deliverables |
| --- | --- | --- | --- | --- |
| 1 | ✅ Done | Bookings Domain | Persist seat reservations with a cancellable lifecycle | Prisma models (`Booking`, `BookingSeat`), booking service/controller, seat locking + availability reconciliation, Swagger docs, tests |
| 2 | ✅ Done | Booking Documents | Secure file uploads for compliance paperwork | Storage abstraction, Prisma metadata, upload/download endpoints, validation |
| 3 | ✅ Done | Invoicing | Generate and expose booking invoices | Prisma `Invoice`/`InvoiceLineItem` models, API endpoints, tax calculations, Swagger docs, tests |
| 4 | ✅ Done | Payments Integration (Paymob) | Capture and track payment intents | Prisma `Payment` model, Paymob gateway adapter, webhook + HMAC verification, booking status transitions, tests |
| 5 | ✅ Done | Status Tracker & Admin Flow | Admin confirmation and timeline history | Prisma status history model, user/admin/system timeline entries, superadmin status endpoint with notes, email notifications, tests, docs |
| 6 | ✅ Done | Operational Hardening | Observability, retries, background jobs | Prometheus metrics endpoint, email retry backoff, booking reconciliation telemetry |
| 7 | ✅ Done | Analytics Dashboards | Surface operations and revenue intelligence | Analytics overview API, operations backlog snapshot, performance KPIs, Swagger documentation, e2e coverage |
| 8 | ✅ Done | Agency Partner Intelligence | Highlight top-performing agencies for revenue teams | Agency leaderboard API, confirmation rate metrics, revenue aggregation, e2e coverage |
| 9 | ✅ Done | Demand Forecasting | Predict near-term booking and revenue trends | Forecast analytics API, historical aggregation, Swagger documentation, e2e coverage |

## Notes

- Prisma migrations now include the bookings and booking-documents domain; run `npm run prisma:migrate -- --name add_bookings_domain` (or your chosen name) after pulling changes.
- A new invoices migration was added; apply it with `npm run prisma:migrate -- --name add_invoices` before generating prisma client artifacts.
- Payments now persist through the `Payment` table; run `npm run prisma:migrate -- --name add_payments` after pulling changes.
- Booking status history is captured via a dedicated table; run `npm run prisma:migrate -- --name add_booking_status_history` after pulling changes.
- Booking and document endpoints surface reference codes, seat pricing, and document metadata to support upcoming invoicing and payment features.
- Swagger documentation automatically reflects the new routes and schemas.
- Configure `PAYMOB_API_KEY`, `PAYMOB_HMAC` (or legacy `PAYMOB_HMAC_SECRET`), `PAYMOB_INTEGRATION_ID`, and `PAYMOB_IFRAME_ID` before deploying the payments module.
