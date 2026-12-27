
# Engineering Decisions and Assessment Answers

This document records the implementation decisions and trade-offs for the Live Event Ticketing Platform.

## C1 — Concurrent Seat Holds and the E-3 Problem

**Problem**

Two customers can attempt to hold different seats in the same row at the same time:

- Customer A requests E-1 and E-2.
- Customer B requests E-4 and E-5.

If each transaction locks only its requested seats, both transactions may succeed. That can leave E-3 as an isolated available seat between occupied seats.

**Decision**

The implementation locks the parent event row using PostgreSQL `SELECT ... FOR UPDATE` before checking or creating holds.

This serializes hold creation for the same event. The second transaction must wait until the first transaction commits or rolls back, then it evaluates the latest seat availability.

Requested seat IDs are also sorted before processing to maintain deterministic ordering.

**Trade-off**

Event-level locking is more restrictive than locking individual seats. Customers booking seats in different sections of the same event may have to wait for one another.

I chose this approach because correctness is more important than maximum hold throughput for this assessment. It also protects against the E-3 race, which cannot be solved reliably by locking only the requested seats.

**Verification**

- TC-05: 50 simultaneous requests for the same seats produce exactly one successful hold.
- TC-06: Competing E-1/E-2 and E-4/E-5 requests are repeated 20 times. E-3 is never left isolated.
- TC-07: Reverse-order requests do not produce deadlocks or unexpected server errors.

## C2 — Money Representation and TC-11 Calculation

**Why floating-point money is unsafe**

JavaScript numbers use binary floating-point representation. Many decimal fractions cannot be represented exactly.

For example, a calculation involving `0.1 + 0.2` can produce a result that is not exactly `0.3`.

Repeated percentage calculations and rounding can therefore create discrepancies between:

- The displayed checkout total.
- The amount sent to the payment gateway.
- The amount stored in the database.
- The refund amount.

**Decision**

All monetary values are represented as integer poisha:

- ৳1 = 100 poisha.
- Percentage calculations use integer arithmetic.
- Percentage results are rounded half-up to the nearest poisha.
- The final payable amount is rounded half-up to a whole BDT.

The pricing function is deterministic and receives its pricing timestamp as an argument. It does not read the database or the system clock.

**TC-11 calculation**

Booking Z contains H-1 through H-4 at 2026-12-31 23:59:59 Asia/Dhaka.

| Calculation | Amount |
|---|---:|
| Gross price | ৳4,488.00 |
| Early-bird discount | ৳0.00 |
| Subtotal | ৳4,488.00 |
| STAGE15 coupon | Not eligible |
| Group discount (8%) | ৳359.04 |
| Subtotal after discount | ৳4,128.96 |
| Service fee (2.5%) | ৳103.22 |
| VAT (5%) | ৳211.61 |
| Payable before whole-BDT rounding | ৳4,443.79 |
| Final payable | **৳4,444** |

The STAGE15 coupon is not eligible because the subtotal does not meet its minimum ৳5,000 requirement.

The service fee is 2.5% of ৳4,128.96:

`৳4,128.96 × 2.5% = ৳103.224`, rounded to ৳103.22.

VAT is calculated on the discounted subtotal plus the service fee:

`(৳4,128.96 + ৳103.22) × 5% = ৳211.609`, rounded to ৳211.61.

The final amount is rounded half-up to ৳4,444.

## C3 — Recovering from a Crash after Payment Confirmation

**Problem**

A server can crash after committing a successful payment to the database but before responding to the webhook provider or creating tickets.

If payment confirmation and ticket creation depend on a single in-memory operation, the booking could remain paid without tickets.

**Decision**

The implementation uses a transactional outbox.

When a successful payment is processed, the database transaction:

1. Locks and rechecks the relevant event/payment state.
2. Persists the webhook event.
3. Confirms the booking and payment.
4. Inserts an outbox event requesting ticket issuance.
5. Commits the transaction.

A background worker polls unprocessed outbox records using `FOR UPDATE SKIP LOCKED`.

Ticket creation uses duplicate-safe insertion, so retrying the same job does not create duplicate tickets.

The worker marks the outbox record as processed in the same transaction as ticket creation.

**Recovery**

If the process crashes after the payment transaction commits, the outbox record remains available. A worker started after the restart can process it.

If the worker retries a previously completed operation, duplicate-safe ticket creation prevents duplicate tickets.

This makes the database the durable source of truth rather than relying on an in-memory queue operation.

## C4 — Why Deep Pagination Can Be Slow

**Problem**

Offset pagination becomes increasingly expensive for deep pages.

For example, requesting page 5,000 with a page size of 20 may require the database to scan or skip approximately 99,980 earlier rows before returning the requested page.

An index can help locate and order records, but it does not eliminate the work required to skip a large offset.

**Decision**

The organizer booking list uses cursor-based pagination instead of an increasingly large offset.

The query uses a cursor and deterministic ordering by creation time and booking ID. It requests one additional record to determine whether another page exists.

A supporting composite index should match the event filter and ordering columns, such as:

- `eventId`
- `createdAt`
- `id`

The actual query plan should be verified with `EXPLAIN ANALYZE` rather than assuming an index is being used.

**Trade-off**

Cursor pagination is efficient for sequential navigation, but it is not designed for arbitrary jumps directly to page 5,000. The client must navigate using cursors.

---

## D1 — Database Strategy to Prevent Double-Selling

**Decision**

The implementation uses PostgreSQL transactions and event-level row locking for seat holds.

The event row is locked before checking current availability and creating hold records. This serializes competing hold operations for the same event.

The transaction checks:

- Whether requested seats belong to the event.
- Whether the event is published.
- Whether the seats are already sold.
- Whether another active, unexpired hold exists.
- Whether the requested selection violates the lonely-seat rule.

All requested seats are created as one transaction. If any validation fails, the transaction does not create a partial hold.

Expired holds are treated as available based on their expiration timestamp, even if a background cleanup process has not run.

**Why not rely only on JavaScript checks?**

A JavaScript availability check outside a database transaction has a race condition:

1. Customer A checks a seat and sees it available.
2. Customer B checks the same seat and also sees it available.
3. Both attempt to create a hold.

The database transaction and locking strategy ensure that the second request evaluates the updated state.

**Rejected alternative**

Locking only the requested seat rows was rejected because it does not protect the neighboring seats that influence the lonely-seat rule.

The E-3 concurrency case demonstrates why the lock scope must include the relevant event-level state.

## D1 — Handling the Last Two Adjacent Available Seats

**Decision**

A customer should not be allowed to take only one of two adjacent available seats if doing so creates a new isolated seat.

For example, if E-4 and E-5 are the only two available adjacent seats:

- Selecting E-4 alone is blocked if it leaves E-5 isolated.
- Selecting E-5 alone is blocked if it leaves E-4 isolated.
- Selecting both seats is allowed.

The lonely-seat validation evaluates the resulting row state, not just the selected seats.

An already-isolated available seat is treated differently: it can be booked because the customer did not create that isolated seat.

This distinction is necessary to preserve TC-04 while preventing new isolated seats under TC-02 and TC-03.

## D2 — The Last Two Seats and the Lonely-Seat Rule

The rule is intended to prevent a booking from creating a new single-seat gap.

It is not intended to make every existing isolated seat permanently unbookable.

The implementation therefore distinguishes between:

- A seat that was already isolated before the current request.
- A seat that becomes isolated because of the current request.

Only the second case is a violation.

The rule is checked against the complete row state, including sold seats, active holds, and seats in the current selection.

## D3 — Late Payment after Hold Expiration

**Problem**

A customer can complete payment after their eight-minute seat hold has expired.

The payment provider may deliver the successful webhook after another customer has already reserved or purchased those seats.

**Decision**

A successful payment webhook does not automatically guarantee booking confirmation.

The implementation rechecks seat availability under a database transaction before confirming the booking.

Two outcomes are possible:

**Case A: Seats are still available**

The booking can be confirmed, the payment is marked successful, and the ticket-issuance outbox event is created.

**Case B: Seats have already been sold or are unavailable**

The booking is marked expired, the payment enters `REFUND_PENDING`, and a full refund request is recorded with a reason explaining that the seats are no longer available.

The system does not take seats away from the customer who successfully purchased them first.

**Customer experience**

The customer should receive a clear message that payment succeeded but the seats could not be confirmed. The booking should show the refund-pending state rather than incorrectly showing a confirmed ticket.

## D4 — Booking and Payment State Transitions

Booking and payment states are separate because a booking's lifecycle and a payment's lifecycle are related but not identical.

### Booking transitions

| Current state | Allowed next state | Reason |
|---|---|---|
| PENDING_PAYMENT | CONFIRMED | Payment succeeds and seats remain available |
| PENDING_PAYMENT | EXPIRED | Hold expires or payment fails |
| PENDING_PAYMENT | EXPIRED | Late payment cannot reclaim unavailable seats |
| CONFIRMED | PARTIALLY_REFUNDED | Some seats are cancelled |
| CONFIRMED | CANCELLED | All seats are cancelled |
| PARTIALLY_REFUNDED | PARTIALLY_REFUNDED | Additional seats are cancelled |
| PARTIALLY_REFUNDED | CANCELLED | All remaining seats are cancelled |

A confirmed booking is not downgraded to expired because of a later failed webhook.

### Payment transitions

| Current state | Allowed next state | Reason |
|---|---|---|
| INITIATED | SUCCEEDED | Valid successful payment webhook |
| INITIATED | FAILED | Valid failed payment webhook |
| INITIATED | REFUND_PENDING | Late payment cannot be applied to unavailable seats |
| SUCCEEDED | PARTIALLY_REFUNDED | Some booking seats are refunded |
| SUCCEEDED | REFUND_PENDING | Refund requested |
| PARTIALLY_REFUNDED | REFUND_PENDING | Additional refund processing |
| REFUND_PENDING | REFUNDED | Refund completed |

Terminal or incompatible transitions are rejected or ignored according to the webhook-processing rules.

Duplicate webhook events are handled idempotently. A failed payment webhook arriving after a successful payment does not downgrade the successful payment.

## D5 — Seat Map Design for Mobile and Desktop

The seat map is designed around the customer's primary task: identifying available seats and selecting them without accidentally exceeding the booking limit.

**Design priorities**

1. Make the event and section context clear.
2. Make available, selected, held, and sold seats visually distinguishable.
3. Keep seat labels readable and associated with their rows.
4. Show the current selection and total before checkout.
5. Prevent selecting more than six seats.
6. Explain when a seat is unavailable or when a selection violates the lonely-seat rule.

**Mobile considerations**

The seat map should preserve row and seat relationships rather than compressing seat labels until they become unreadable. The selection summary and primary action should remain easy to reach on a narrow screen.

**Desktop considerations**

The wider layout can show the seat map and booking summary together, reducing the need to switch between the map and the selection details.

The implementation uses the same seat-selection rules on both screen sizes. Responsive presentation must not change booking validation or server-side availability rules.

The repository should include actual desktop and mobile screenshots of the implemented seat map.

## D6 — Detecting Missed WebSocket Messages

**Problem**

A client can disconnect temporarily and miss seat-map updates.

If the client only listens for future messages after reconnecting, its seat map can remain stale.

**Decision**

The WebSocket implementation uses versioned updates and an authoritative snapshot.

When a client connects or reconnects:

1. It authenticates using its access token.
2. It requests the event's current seat-map state.
3. The server sends a snapshot with the current version.
4. The client records that version.
5. The server sends subsequent seat-map updates.

When the client receives an update, it compares the incoming version with the last known version.

If a version gap is detected, the client refetches the authoritative event snapshot instead of assuming it received every update.

After reconnecting, the client also refetches the snapshot. This recovers from missed messages without requiring a manual page reload.

**Trade-off**

A full snapshot is more expensive than applying a small incremental update. However, it is a simple and reliable recovery strategy for this assessment.

## D7 — Scaling to 20,000 Users Opening a Seat Map at Once

This is a design exercise. The implementation is not intended to simulate 20,000 simultaneous users.

**What would likely break first?**

The first bottleneck would likely be the WebSocket connection and event fan-out layer.

A single application process must manage many open connections, authenticate clients, send snapshots, and distribute updates.

The database may also become a bottleneck if every new connection independently loads a large seat-map snapshot.

**Changes I would make, in order**

1. Measure connection capacity, event-loop delay, memory usage, database connection usage, and snapshot latency.
2. Run multiple stateless WebSocket gateway instances behind a load balancer.
3. Introduce a shared publish/subscribe layer so a seat update committed by one instance reaches clients connected to other instances.
4. Cache authoritative seat-map snapshots and invalidate or update them after committed seat changes.
5. Add connection limits, message backpressure, and sensible reconnect jitter.
6. Use database connection pooling and ensure snapshot queries use suitable indexes.
7. Partition high-volume event traffic so one very popular event does not overload every application instance.
8. Add monitoring and load tests for connection counts, update latency, dropped messages, and recovery behavior.

**Correctness remains the priority**

Scaling must not move seat availability decisions into an unreliable cache.

PostgreSQL remains the source of truth for holds, bookings, and sold seats. WebSocket messages communicate changes; clients recover through authoritative snapshots.

---

## C4 — Query Count and Report Performance

The organizer reports use aggregate SQL queries rather than loading every booking into application memory and calculating totals in JavaScript.

The booking list uses a bounded page size and selects only the fields needed by the dashboard.

The report integration tests verify that the SQL query count remains constant when requesting 10 versus 100 booking rows.

The performance dataset contains 200,000 paid bookings.

Measured endpoint averages:

| Endpoint | Average response time |
|---|---:|
| Daily revenue | 0.138 seconds |
| Section occupancy | 0.168 seconds |
| Organizer booking list | 0.082 seconds |

All three measured endpoints are below the 300 ms assessment target in the tested local environment.

These timings are measurements from the test environment, not a guarantee of production latency.

See `PERFORMANCE.md` for the query-plan comparison and optimization notes.
