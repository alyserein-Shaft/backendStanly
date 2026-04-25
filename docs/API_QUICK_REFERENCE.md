# API Quick Reference Card

## 🚀 Base URLs

- **Local Development**: `http://localhost:3000/api/v1`
- **Production**: `https://gaber-airplans.onrender.com/api/v1`
- **Swagger Docs**: `http://localhost:3000/api/v1/docs`

## 🔐 Authentication

### Register

```bash
POST /auth/register
{
  "name": "John Smith",
  "email": "john.smith@example.com",
  "password": "SecureP@ss123!"
}
    "seatNumber": "10B",
    "files": [{
      "type": "PASSPORT",
      "originalFilename": "passport.pdf",
      "mimeType": "application/pdf",
      "base64Content": "<base64-encoded-document>"
    }]

### Login


- Passenger `files` is optional—omit the field entirely or send an empty array when no attachments are needed.
- Each inline file is limited to 10 MB; the combined payload across passengers must stay under 20 MB.
- Use document `type` values returned by `/bookings/required-documents` for consistency.
```bash
POST /auth/login
{
  "email": "john.smith@example.com",
  "password": "SecureP@ss123!"
}
```

→ Returns: `{ accessToken, expiresIn, user }`

#### JWT lifetimes

- `SUPERADMIN`: 6 hours
- `AGENCY`: 24 hours
- `USER`: 30 days

### Use Token

```bash
Authorization: Bearer <your-jwt-token>
```

## ✈️ Flights (Public)

### Search Flights

```bash
GET /trips?from=Cairo&to=Dubai&departureFrom=2025-10-15T00:00:00.000Z
```

### Get Flight Details

```bash
GET /trips/:tripId
```

### Create Trip (Admin)

```bash
POST /trips
{
  "airlineName": "Egypt Air",
  "flightNumber": "MS123",
  "direction": "OUTBOUND",
  "origin": "Cairo",
  "destination": "Dubai",
  "departureDate": "2025-10-01",
  "departureTime": "08:00",
  "arrivalDate": "2025-10-01",
  "arrivalTime": "12:30",
  "basePrice": 299.99,
  "infantPrice": 59.99,
  "currency": "USD",
  "totalSeats": 180,
  "returnTrip": {
    "departureDate": "2025-10-08",
    "departureTime": "09:00",
    "arrivalDate": "2025-10-08",
    "arrivalTime": "13:20"
  }
}
```

- Date fields accept `DD-MM-YYYY` or `YYYY-MM-DD`; time fields use 24-hour `HH:mm`.
- When `returnTrip` is provided, an opposite-direction flight is created automatically and the response exposes its id via `returnTripId`.

## 📋 Bookings (Authenticated)

### Create Booking

```bash
POST /bookings
{
  "tripId": "uuid",
  "channel": "ONLINE",
  "travelerContact": {
    "email": "...",
    "phone": "+20...",
    "emergencyContact": "+20..."
  },
  "passengers": [{
    "title": "Mr",
    "firstName": "John",
    "lastName": "Smith",
    "dateOfBirth": "1990-05-15",
    "nationality": "Egyptian",
    "passportNumber": "A12345678",
    "passportExpiry": "2028-12-31",
    "seatNumber": "10B",
    "files": [{
      "type": "PASSPORT",
      "originalFilename": "passport.pdf",
      "mimeType": "application/pdf",
      "base64Content": "<base64-encoded-document>"
    }]
  }]
}
```

- Optional passenger `files` accept inline base64 uploads (10 MB max per file, 20 MB total per booking request).
- Valid `type` values match required document codes exposed by `/bookings/required-documents`.
- Booking responses return each passenger attachment with a `downloadUrl` you can call (relative to `/api/v1`) to fetch the stored file.

### List My Bookings

```bash
GET /bookings?page=1&limit=10
```

### Get Booking Details

```bash
GET /bookings/:bookingId
```

## 💳 Payments

### Create Payment Intent

```bash
POST /bookings/:bookingId/payments/intent
{
  "provider": "PAYMOB",
  "amount": 299.99,
  "currency": "EGP"
}
```

→ Returns: `{ payment_url, payment_token }`

## 📄 Invoices

### Generate Invoice

```bash
POST /bookings/:bookingId/invoices
{
  "dueDate": "2025-10-09T23:59:59.000Z",
  "taxRate": 0.14,
  "notes": "Payment due within 7 days"
}
```

## 🔢 HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200 | Success |
| 201 | Created |
| 400 | Bad Request (validation error) |
| 401 | Unauthorized (login required) |
| 403 | Forbidden (insufficient permissions) |
| 404 | Not Found |
| 409 | Conflict (duplicate entry) |
| 429 | Too Many Requests (rate limit) |
| 500 | Internal Server Error |

## 📊 Booking Statuses

| Status | Description |
|--------|-------------|
| `PENDING_PAYMENT` | Awaiting payment (online) |
| `PENDING_CONFIRMATION` | Awaiting agency approval |
| `CONFIRMED` | Payment received, booking confirmed |
| `CANCELLED` | Cancelled by user or system |
| `EXPIRED` | Payment timeout exceeded |

## 🎭 User Roles

| Role | Permissions |
|------|-------------|
| `USER` | Book flights, view own bookings |
| `AGENCY` | Create offline bookings |
| `SUPERADMIN` | Full system access |

## 👥 Users (Superadmin)

### List Users

```bash
GET /users?role=AGENCY&search=vip
```

- Requires SUPERADMIN bearer token
- `role` filters to a specific role; omit for all roles
- `search` performs a case-insensitive match on name and email

## ⚡ Rate Limits

- **100 requests per minute** per IP address
- Exceeding limit returns `429 Too Many Requests`

## 🧪 Test Credentials

**Regular User:**

```text
Email: user@example.com
Password: TestP@ss123!
```

**Superadmin:**

```text
Email: admin@example.com
Password: AdminP@ss123!
```

## 🛠️ cURL Examples

**Register:**

```bash
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"John Smith","email":"john@example.com","password":"SecureP@ss123!"}'
```

**Login:**

```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"john@example.com","password":"SecureP@ss123!"}'
```

**Search Flights:**

```bash
curl "http://localhost:3000/api/v1/trips?from=Cairo&to=Dubai"
```

**Create Booking:**

```bash
curl -X POST http://localhost:3000/api/v1/bookings \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d @booking.json
```

## 📚 Resources

- **Full API Docs**: `/docs/API_EXAMPLES.md`
- **Swagger UI**: `http://localhost:3000/api/v1/docs`
- **Architecture**: `/docs/SWAGGER_ENHANCEMENTS.md`

## 🐛 Common Issues

**401 Unauthorized**: Include `Authorization: Bearer <token>` header

**400 Bad Request**: Check request body matches DTO schema

**409 Conflict**: Email already registered, use different email

**429 Rate Limit**: Wait 60 seconds before retry

---

**💡 Pro Tip**: Always use the interactive Swagger UI at `/api/v1/docs` for testing!
