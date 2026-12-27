# Live Event Ticketing Platform

A full-stack live event ticketing application built with React, NestJS, PostgreSQL, and Redis.

The platform supports event discovery, interactive seat selection, atomic seat holds, booking checkout, fake payment processing, signed payment webhooks, ticket issuance, cancellations, refunds, real-time seat-map updates, and organizer analytics.

**Development effort:** Approximately 50 focused hours.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, TypeScript |
| Styling | Tailwind CSS 4 |
| Backend | NestJS 11, TypeScript |
| Database | PostgreSQL 16 |
| ORM | Prisma 7 |
| Queue / Cache | Redis 7 |
| Realtime | WebSocket (`ws`) |
| Validation | Zod |
| Monorepo | Bun workspaces, Turborepo |
| Testing | Vitest |

## Project Structure

```text
event-ticketing-platform/
├── apps/
│   ├── server/                 # NestJS backend API
│   └── web/                    # React + Vite frontend
├── packages/
│   ├── db/                     # Prisma schema, client and seed scripts
│   └── validation/             # Shared validation schemas
├── docker-compose.yml
├── PERFORMANCE.md
├── README.md
└── package.json
```

## Requirements

Install the following tools before starting:

- Bun 1.4+
- Docker
- Docker Compose
- Git

## Installation

Clone the repository and enter the project directory:

```bash
git clone https://github.com/Rashad-Stack/event-ticketing-platform
cd event-ticketing-platform
```

Install dependencies:

```bash
bun install
```

## Environment Configuration

Create the local environment files:

```bash
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env
```

### Backend Environment

Configure `apps/server/.env`:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | JWT signing secret |
| `PAYMENT_WEBHOOK_SECRET` | Payment webhook HMAC secret |
| `REDIS_URL` | Redis connection string |
| `CORS_ORIGIN` | Allowed frontend origin |
| `NODE_ENV` | Runtime environment |

Example local development configuration:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/event-ticketing-platform
JWT_SECRET=replace-with-a-strong-random-secret
PAYMENT_WEBHOOK_SECRET=replace-with-a-different-random-secret
REDIS_URL=redis://localhost:6379
CORS_ORIGIN=http://localhost:5173
NODE_ENV=development
```

Generate unique secrets for JWT and webhook signing.

### Frontend Environment

Configure `apps/web/.env`:

```env
VITE_SERVER_URL=http://localhost:3000
```

Never commit `.env` files or production secrets.

## Database Setup

Start PostgreSQL and Redis:

```bash
docker compose up -d db redis
```

Apply the Prisma schema:

```bash
bun run db:push
```

Generate the Prisma client:

```bash
bun run db:generate
```

Seed the demo organizer and main event:

```bash
bun run packages/db/prisma/seed.ts
```

### Demo Organizer Account

| Field | Value |
|---|---|
| Email | `organizer@ticketing.local` |
| Password | `DemoOrganizer123!` |
| Role | ORGANIZER |
| Event | Dhaka Winter Concert |
| Event ID | `30000000-0000-4000-8000-000000000001` |
| Total seats | 158 |

The normal seed creates the demo organizer, venue, event, sections, pricing, and seats.

## Architecture and Data Integrity

### Authentication and Authorization

The backend uses signed JWT access tokens for authentication.

- Passwords are hashed using Argon2id.
- Protected REST endpoints validate the JWT on the server.
- Customer and organizer permissions are enforced using role guards.
- Customers can access only their own bookings.
- Organizers can access only their own events and reports.
- The frontend stores the access token in `sessionStorage`, rather than `localStorage`. This limits persistence to the browser tab's session, although it does not eliminate XSS risks.

### Database Constraints and Indexes

PostgreSQL is the source of truth for booking and seat availability.

Important uniqueness constraints:

| Table | Constraint |
|---|---|
| User | Unique email |
| VenueSection | Unique `(venueId, code)` |
| Seat | Unique `(venueSectionId, row, number)` and `(venueSectionId, label)` |
| EventSectionPricing | Unique `(eventId, venueSectionId)` |
| SeatHoldRequest | Unique `(userId, idempotencyKey)` |
| Booking | Unique idempotency key |
| Payment | Unique provider reference and idempotency key |
| PaymentWebhookEvent | Unique provider event ID |
| Ticket | Unique booking seat and ticket code |
| Promotion | Unique `(eventId, code)` |
| RefundAllocation | Unique `(refundId, bookingSeatId)` |

Important query indexes cover event availability, hold expiration, booking ownership and status, payment status, refund lookup, and outbox processing. These include:

- `SeatHold(eventId, seatId, status, expiresAt)`
- `SeatHoldRequest(userId, idempotencyKey)`
- `Booking(eventId, status, expiresAt)`
- `Booking(userId, createdAt)`
- `BookingSeat(eventId, seatId, status)`
- `Payment(bookingId, status)`
- `OutboxEvent(processedAt, availableAt)`

### Concurrency and Transaction Strategy

Seat holds are created inside PostgreSQL transactions. The implementation locks the event row with `SELECT ... FOR UPDATE` before checking availability and creating holds.

This deliberately serializes hold requests for the same event. It protects not only the requested seats but also neighboring seats involved in the lonely-seat rule.

Expired holds are ignored based on their expiration timestamps, so availability does not depend on a background cleanup job.

Payment webhook processing uses durable event records and a transactional outbox. Ticket creation is duplicate-safe, allowing background processing to recover after a restart.

## Running the Application

### Option 1: Local Development

Start infrastructure:

```bash
docker compose up -d db redis
```

Start the backend in terminal 1:

```bash
bun run dev:server
```

Start the frontend in terminal 2:

```bash
bun run dev:web
```

Local development URLs:

| Application | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:3000 |
| WebSocket | ws://localhost:3000/ws/seat-map |

### Option 2: Docker Compose

Configure the environment files, then run:

```bash
docker compose up --build -d
```

Docker service URLs:

| Service | URL |
|---|---|
| Frontend | http://localhost:3001 |
| Backend API | http://localhost:3000 |
| PostgreSQL | localhost:5432 |
| Redis | localhost:6379 |

Check running services:

```bash
docker compose ps
```

View backend logs:

```bash
docker compose logs -f server
```

Stop services without deleting persistent database volumes:

```bash
docker compose down
```

## Application Features

### Customer Features

- Browse published events.
- View event details and interactive seat maps.
- Select up to six seats per booking.
- Create an eight-minute seat hold.
- Prevent concurrent customers from reserving the same seats.
- Enforce seat adjacency and lonely-seat rules.
- Complete checkout using the fake payment gateway.
- View bookings and issued tickets.
- Cancel eligible seats and calculate refunds.

### Organizer Features

- View events belonging to the authenticated organizer.
- Review daily revenue and booking counts.
- View section occupancy and refunds.
- Search bookings by customer email.
- Filter bookings by status and date range.
- Navigate booking results using cursor pagination.

### Platform Features

- Transactional seat reservation.
- Database-level concurrency protection.
- Idempotent hold and booking requests.
- Integer-poisha pricing calculations.
- Early-bird and promotional discounts.
- HMAC-SHA256 payment webhook verification.
- Duplicate and out-of-order webhook handling.
- Durable webhook processing with an outbox worker.
- Automatic ticket issuance.
- Authenticated real-time seat-map updates.
- Organizer-scoped reporting endpoints.

## API Overview

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Register a customer |
| POST | `/auth/login` | Authenticate a user |

### Events

| Method | Endpoint | Description |
|---|---|---|
| GET | `/events` | List published events |
| GET | `/events/:eventId` | Retrieve event and seat-map information |
| GET | `/organizer/events` | List organizer-owned events |

### Seat Holds

| Method | Endpoint | Description |
|---|---|---|
| POST | `/holds` | Create an atomic seat hold |

Seat hold requests require authentication and an `Idempotency-Key` header.

### Bookings

| Method | Endpoint | Description |
|---|---|---|
| POST | `/bookings` | Create a booking |
| GET | `/bookings` | List customer bookings |
| GET | `/bookings/:bookingId` | Retrieve an owned booking |
| PATCH | `/bookings/:bookingId/cancel` | Cancel selected seats |

### Payments

| Method | Endpoint | Description |
|---|---|---|
| POST | `/payments/fake` | Simulate a fake payment |
| POST | `/webhooks/payment` | Receive payment webhooks |

### Organizer Reports

| Method | Endpoint | Description |
|---|---|---|
| GET | `/organizer/reports/:eventId/daily-revenue` | Daily revenue report |
| GET | `/organizer/reports/:eventId/section-occupancy` | Section occupancy report |
| GET | `/organizer/reports/:eventId/bookings` | Search and paginate bookings |

Protected endpoints require authentication and appropriate role permissions.

## Testing

Run all application test suites:

```bash
bun run test
```

Run backend tests:

```bash
bun run --filter server test
```

Run frontend tests:

```bash
bun run --filter web test
```

Check TypeScript:

```bash
bun run check-types
```

Build the applications:

```bash
bun run build
```

## Performance Testing

The project includes a dedicated performance seed for testing organizer reports with 200,000 paid bookings.

Run the normal seed first, then execute:

```bash
bun run packages/db/prisma/seed-performance.ts
```

The performance dataset creates:

| Data | Quantity |
|---|---:|
| Performance customers | 1,000 |
| Bookings | 200,000 |
| Booking seats | 200,000 |
| Payments | 200,000 |
| Tickets | 200,000 |

Performance customer email format:

```text
performance.customer.0001@ticketing.local
```

Password for performance customers:

```text
PerformanceCustomer123!
```

**Important:** The performance seed refuses to run if its event or performance customers already exist. It is not safe to run repeatedly.

Performance event ID:

```text
40000000-0000-4000-8000-000000000001
```

See [PERFORMANCE.md](./PERFORMANCE.md) for benchmark results, query performance, and SQL execution-plan analysis.

## Architecture and Assessment Documentation

The following documents provide additional implementation details:

| Document | Description |
|---|---|
| `DECISIONS.md` | Architecture decisions and technical trade-offs |
| `ANSWERS.md` | Assessment questions and calculated answers |
| `REVIEW.md` | Code review findings and suggested fixes |
| `PERFORMANCE.md` | Performance benchmarks and query-plan analysis |

## Known Limitations

- Payments use a fake gateway; no real payment provider is integrated.
- Refund records are persisted, but external refund execution is not integrated.
- Production deployment, monitoring, and operational infrastructure are outside this assessment's implementation scope.

## License

Created as a full-stack technical assessment project.

## Seat Map Screenshots

The responsive seat map was tested at desktop and mobile viewport sizes.

**Desktop**

![Desktop seat map](docs/screenshots/seat-map-desktop.png)

**Mobile**

![Mobile seat map](docs/screenshots/seat-map-mobile.png)
