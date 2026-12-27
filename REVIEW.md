# Code Review — Appendix D

The following findings are based on the supplied Appendix D implementation. Findings are ordered approximately by severity and impact.

## 1. Critical — User identity is trusted from the request body

**Location:** `create_hold`, line 3.

```python
user = User.objects.get(id=request.data["user_id"])
```

**Problem:** The endpoint accepts the customer identity from an untrusted request field. An authenticated customer could submit another user's ID and create holds under that account.

**Example:** Customer A sends `user_id` belonging to Customer B. The server creates the hold for B instead of A.

**Fix:** Authenticate the request and obtain the user from the server-side authentication context (`request.user`). Never accept the acting user's identity from the request body.

## 2. Critical — Hold creation is not atomic

**Location:** `create_hold`, lines 5–11.

**Problem:** The code creates holds one seat at a time. If a later seat is unavailable, earlier seats have already been held. There is no transaction to roll back the partial selection.

**Example:** A customer requests seats C-1 and C-2. C-1 is held successfully, but C-2 is unavailable. The endpoint returns an error while C-1 remains held.

**Fix:** Validate the complete selection and create all holds in one database transaction. Any failure must roll back the entire selection.

## 3. Critical — Concurrent requests can hold the same seat

**Location:** `create_hold`, lines 6–10.

**Problem:** Checking whether an active hold exists and then inserting a hold are separate operations. Two requests can both observe that a seat is free before either inserts its hold.

**Example:** Customers A and B concurrently request C-1. Both queries find no active hold, and both create a hold.

**Fix:** Use a database concurrency strategy, such as locking the event or relevant seat rows within a transaction, combined with appropriate database constraints. A JavaScript or application-level availability check alone is insufficient.

## 4. Critical — The endpoint does not enforce the seat-selection rules

**Location:** `create_hold`, lines 5–6.

**Problem:** There is no validation that the selection contains at most six seats, that all seats belong to the requested event, or that the seats are unique. It also does not enforce the lonely-seat rule.

**Example:** A customer submits seven seats, or submits seats from two different events. The endpoint may create holds for the entire selection.

**Fix:** Validate the complete request before writing anything: require 1–6 unique seats, verify every seat belongs to the same requested event, and evaluate all lonely-seat violations together.

## 5. High — The hold-expiry timestamp uses an inconsistent clock

**Location:** `create_hold`, lines 6 and 9.

**Problem:** The code calls `datetime.now()` separately when checking expiry and creating each hold. It uses the application server's clock and does not establish one consistent transaction timestamp.

**Example:** A multi-seat selection can receive slightly different expiry times. Clock differences between application instances can also cause inconsistent availability decisions.

**Fix:** Capture one server-side UTC timestamp for the operation and derive every expiry from it. Use database-side time or a consistent server-time policy for expiry checks. Ensure expired holds are considered available even if a cleanup worker has stopped.

## 6. High — No idempotency protection for hold retries

**Location:** `create_hold`, lines 2–13.

**Problem:** The endpoint does not accept or persist an idempotency key. A retry after a timeout can create another hold or return a different result from the original request.

**Example:** A customer clicks Reserve twice because the first response is delayed. The second request may conflict with the first or create additional hold records.

**Fix:** Require an `Idempotency-Key`, persist it with a request hash, and return the original hold result for a matching retry. Reject reuse of the same key with a different request.

## 7. High — WebSocket updates are broadcast before the operation is safely committed

**Location:** `create_hold`, line 11.

**Problem:** The endpoint broadcasts a seat as HELD immediately after an individual insert, without an encompassing transaction. The broadcast can happen even if a later seat causes the selection to fail.

**Example:** A customer selects C-1 and C-2. C-1 is broadcast as HELD, but C-2 fails. The database and other clients can disagree about the final state.

**Fix:** Publish seat-map changes only after the complete transaction commits. Use a transactional outbox if reliable delivery across process crashes is required. Clients should be able to resynchronize from an authoritative seat-map snapshot.

## 8. High — Floating-point arithmetic is used for ticket prices

**Location:** `create_hold`, lines 12–13.

```python
total = sum(float(s.section.price) for s in seats)
```

**Problem:** Binary floating-point cannot represent many decimal currency values exactly. Rounding the final total can produce incorrect monetary results, particularly when discounts, fees, VAT, and per-seat allocations are added.

**Example:** A percentage calculation can produce a fractional poisha result that is rounded differently from the required half-up policy.

**Fix:** Store and calculate all money as integer poisha. Apply explicit half-up rounding at each required calculation stage. Allocate discounts per seat using the largest-remainder method.

## 9. High — Pricing rules and server-side booking validation are missing

**Location:** `create_hold`, lines 12–13.

**Problem:** The response only adds 5% to the sum of seat prices. It ignores the required early-bird promotion, group discount, STAGE15 eligibility and cap, service-fee minimum and maximum, and the specified VAT calculation base.

**Example:** A qualifying five-seat booking with STAGE15 should compare the group discount against the coupon discount. This code always applies neither and calculates only a flat 5% addition.

**Fix:** Use a pure pricing function based on the hold creation timestamp. Calculate discounts, fee, VAT, and payable according to the assessment rules. Persist the resulting price breakdown so that later payment uses the same fixed price.

## 10. Critical — Webhook signature verification does not authenticate the raw request

**Location:** `payment_webhook`, lines 18–20.

**Problem:** The signature is calculated from `json.dumps(body)` rather than the exact raw request bytes. JSON serialization can change whitespace, key ordering, or formatting. The implementation also does not use a timestamp-bound signature.

**Example:** A legitimate request signed over its original raw body may be rejected if re-serialization changes its bytes. A captured valid signature may also be replayed later.

**Fix:** Verify HMAC-SHA256 over `timestamp + "." + raw_body`, enforce the allowed timestamp window, validate the signature format, and use a constant-time comparison such as `hmac.compare_digest`.

## 11. Critical — Webhook processing has no durable event idempotency

**Location:** `payment_webhook`, lines 18–25.

**Problem:** The webhook does not persist provider event IDs or maintain a durable record of received events. Repeated delivery can execute the same payment handling and ticket-email operation repeatedly.

**Example:** The payment provider retries the same `payment.succeeded` event three times. The endpoint can send three ticket emails.

**Fix:** Persist every received webhook using a unique provider event ID. Process it transactionally and make duplicate deliveries return the existing result without repeating side effects.

## 12. Critical — Payment amount and payment ownership are not verified

**Location:** `payment_webhook`, lines 21–24.

**Problem:** The code looks up a booking using only `payment_ref`. It never compares the webhook amount against the booking's expected payable amount.

**Example:** A validly signed event contains an amount smaller than the booking total. The booking is still marked PAID.

**Fix:** Find the expected payment, verify the payment reference and exact amount in integer poisha, and reject mismatches without confirming the booking. Record the processing error for organizer investigation.

## 13. High — Payment state transitions are not protected

**Location:** `payment_webhook`, lines 22–23.

**Problem:** Every incoming event overwrites the booking status. There is no transition validation, transaction lock, or protection against late and out-of-order events.

**Example:** A booking receives `payment.succeeded`, then a delayed `payment.failed` event. The second event changes a paid booking to FAILED.

**Fix:** Lock and re-read the relevant payment and booking records inside a transaction. Apply only legal state transitions. A failed or late event must never downgrade an already-paid booking.

## 14. Critical — A late payment can confirm a booking whose seats have been sold

**Location:** `payment_webhook`, lines 21–25.

**Problem:** The webhook marks a booking PAID without checking whether its hold is still active or whether another customer has acquired the seats.

**Example:** Customer A's hold expires. Customer B books and pays for the same seats. A's delayed success webhook arrives and marks A's booking PAID as well.

**Fix:** Verify hold expiry and seat availability under the same concurrency protection used by seat holds. If the seats are no longer available, do not confirm the booking; mark the payment for refund handling and record the reason.

## 15. High — Ticket-email delivery is not recoverable after a process crash

**Location:** `payment_webhook`, line 24.

**Problem:** The database save and email operation are separate side effects. A crash after saving PAID but before sending the email can leave a paid booking without ticket delivery. Retrying the webhook may also duplicate emails.

**Example:** The booking is saved as PAID, then the server crashes before `send_ticket_email()` runs. A duplicate webhook may be ignored or may send another email depending on the implementation.

**Fix:** Write a durable outbox event in the same transaction as the payment state change. A background worker should process the event idempotently and recover unprocessed jobs after restart.

## 16. Critical — Sales-report SQL is vulnerable to injection

**Location:** `sales_report`, lines 31–32.

```python
cur.execute(f"SELECT id FROM booking WHERE event_id = {event_id} "
            f"AND created_at::date = '{day}'")
```

**Problem:** Both `event_id` and `day` are interpolated directly into SQL. They are request-controlled values and are not safely parameterized.

**Example:** A malicious date or event ID containing SQL syntax can alter the query and potentially expose or manipulate data.

**Fix:** Use parameterized SQL with placeholders, validate the UUID and date formats, and enforce organizer ownership before querying.

## 17. High — Report access control and ownership are missing

**Location:** `sales_report`, lines 29–30 and 33–36.

**Problem:** The report endpoint does not require an authenticated organizer or verify that the requested event belongs to that organizer. It returns customer email addresses, seat labels, and booking totals.

**Example:** An unrelated authenticated customer or another organizer could request a report for an event they do not own.

**Fix:** Require the organizer role, scope the event query by the authenticated organizer's ID, and return 403 or 404 when access is not permitted.

## 18. High — The report uses an unsafe and incomplete date filter

**Location:** `sales_report`, line 30 and line 32.

**Problem:** The code accepts one unvalidated date and uses `created_at::date`, which applies the database session timezone rather than the required Asia/Dhaka business-day boundary. It also does not support a date range or zero-revenue days.

**Example:** A booking at 18:15 UTC on 30 December belongs to 31 December in Dhaka, but a UTC database session groups it under 30 December.

**Fix:** Validate date-range inputs and use explicit `Asia/Dhaka` conversion when grouping. Generate the requested date series so days without bookings are included with zero revenue.

## 19. High — The report has N+1 database queries

**Location:** `sales_report`, lines 33–36.

**Problem:** The code first retrieves booking IDs and then accesses each booking's user and seats. Without eager loading or aggregation, accessing related records can trigger additional queries for every booking.

**Example:** A report containing 500 bookings can trigger hundreds or thousands of database queries instead of a bounded number.

**Fix:** Use a small number of SQL aggregation queries or ORM queries with appropriate joins and prefetching. Return only required fields and aggregate revenue, seats, and counts in the database.

## 20. Medium — The report loads every matching booking into application memory

**Location:** `sales_report`, lines 31–36.

**Problem:** There is no pagination, cursor, result limit, or aggregation. Large events can return huge result sets and consume excessive memory and response time.

**Example:** A 200,000-booking event can force the API to load and serialize a massive response.

**Fix:** Use cursor pagination for booking lists and SQL aggregation for revenue and occupancy. Add indexes that match the actual filters and ordering, then verify performance with `EXPLAIN ANALYZE`.

---

## Summary

The most serious problems are the absence of server-side identity and authorization, non-atomic and race-prone holds, unsafe payment-webhook verification, invalid payment-state handling, and SQL injection.

The implementation also does not meet the assessment's pricing, refund, idempotency, reporting, or recovery requirements. These are correctness and security issues, not merely style improvements.

The replacement implementation should enforce authorization and database invariants on the server, persist payment events and outbox jobs, use integer poisha for all monetary calculations, and keep reporting queries bounded and indexed.