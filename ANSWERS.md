# Assessment Answers

All monetary calculations use integer poisha (100 poisha = ৳1). Ticket prices and section capacities are taken from `packages/db/prisma/seed.ts`. Pricing rules are implemented in `apps/server/src/pricing/pricing.service.ts`.

## Q1 — Appendix B booking totals

| Booking | Gross | Early bird | Booking discount | Fee | VAT | Payable |
|---|---:|---:|---:|---:|---:|---:|
| B1 | ৳7,000.00 | ৳0.00 | ৳0.00 | ৳150.00 | ৳357.50 | **৳7,508** |
| B2 | ৳9,000.00 | ৳1,080.00 | ৳633.60 group | ৳150.00 | ৳371.82 | **৳7,808** |
| B3 | ৳3,825.00 | ৳459.00 | ৳0.00 | ৳84.15 | ৳172.51 | **৳3,623** |
| B4 | ৳3,825.00 | ৳0.00 | ৳0.00 | ৳95.63 | ৳196.03 | **৳4,117** |
| B5 | ৳8,025.00 | ৳0.00 | ৳642.00 group | ৳150.00 | ৳376.65 | **৳7,910** |
| B6 | ৳21,000.00 | ৳0.00 | ৳1,680.00 group | ৳150.00 | ৳973.50 | **৳20,444** |
| **Total** | | | | | | **৳51,410** |

The payable amount is rounded half-up to the nearest whole BDT.

## Q2 — Revenue by Asia/Dhaka business day

The booking timestamps are converted to `Asia/Dhaka` before grouping. Grouping directly by UTC date would incorrectly assign several bookings to the previous business day.

| Dhaka business date | Bookings | Revenue |
|---|---:|---:|
| 30 Dec 2026 | 1 | ৳7,508 |
| 31 Dec 2026 | 2 | ৳11,431 |
| 1 Jan 2027 | 1 | ৳4,117 |
| 10 Jan 2027 | 2 | ৳28,354 |
| **Total** | **6** | **৳51,410** |

Timestamp conversions that cross a business-day boundary:

- B2: 30 Dec 18:15 UTC → 31 Dec 00:15 Dhaka.
- B3: 31 Dec 17:59:59 UTC → 31 Dec 23:59:59 Dhaka.
- B4: 31 Dec 18:00 UTC → 1 Jan 00:00 Dhaka.
- B5: 9 Jan 18:00 UTC → 10 Jan 00:00 Dhaka.
- B6: 10 Jan 06:30 UTC → 10 Jan 12:30 Dhaka.

## Q3 — B5 pricing and STAGE15 eligibility

B5 is created at `2027-01-09T18:00:00Z`, exactly midnight on 10 January in Dhaka.

The coupon requires the booking time to be strictly before that cutoff. Therefore, STAGE15 is not eligible. Early bird has also already ended.

Calculation:

| Item | Amount |
|---|---:|
| 3 GOLD seats (D5, D6, D7) | ৳6,750.00 |
| 1 SILVER seat (H8) | ৳1,275.00 |
| Gross / subtotal | ৳8,025.00 |
| Early bird | ৳0.00 |
| Group discount (8%) | -৳642.00 |
| Discounted subtotal | ৳7,383.00 |
| Service fee (capped) | ৳150.00 |
| VAT (5% of ৳7,533.00) | ৳376.65 |
| Total before whole-BDT rounding | ৳7,909.65 |
| **Payable** | **৳7,910** |

## Q4 — B2 cancellation refund

B2 cancels C3 and C4 at `2027-01-12T13:00:01Z`.

The event starts at `2027-01-15T13:00:00Z`. The cancellation is 71 hours, 59 minutes and 59 seconds before the event, so the applicable refund tier is **50%**, not 90%.

B2 has four equal-price GOLD seats. After the 8% group discount, each seat's allocated final price is ৳1,821.60.

| Seat | Final allocated price | Refund rate | Refund |
|---|---:|---:|---:|
| C3 | ৳1,821.60 | 50% | ৳910.80 |
| C4 | ৳1,821.60 | 50% | ৳910.80 |
| **Total** | **৳3,643.20** | | **৳1,821.60** |

Service fee and VAT are not refunded.

## Q5 — Section occupancy after Q4

The two canceled seats, C3 and C4, are excluded from sold-seat occupancy. Capacity comes from the seeded section seat counts.

| Section | Capacity | Active sold seats | Occupancy |
|---|---:|---:|---:|
| A | 10 | 8 | 80.00% |
| B | 10 | 0 | 0.00% |
| C | 12 | 2 | 16.67% |
| D | 12 | 3 | 25.00% |
| E | 12 | 0 | 0.00% |
| F | 12 | 0 | 0.00% |
| G | 15 | 6 | 40.00% |
| H | 15 | 1 | 6.67% |
| J | 15 | 0 | 0.00% |
| K | 15 | 0 | 0.00% |
| L | 15 | 0 | 0.00% |
| M | 15 | 0 | 0.00% |
| **Total** | **158** | **20** | **12.66%** |

## Q6 — Minimum sold seats in section C

Section C has 12 seats arranged as three rows of four seats each.

The minimum is **six sold seats**. One valid arrangement is:

| Row | Seat 1 | Seat 2 | Seat 3 | Seat 4 |
|---|---|---|---|---|
| A | Free | Free | Sold | Sold |
| B | Free | Free | Sold | Sold |
| C | Free | Free | Sold | Sold |

If a customer selects either free seat in a row, the other free seat becomes isolated: its neighbouring seat is now taken and its other side is the row boundary or a taken seat. The selection is therefore blocked by the lonely-seat rule.

Why six is the minimum: each four-seat row can have at most two free seats while ensuring that every remaining free seat is blocked as a single-seat selection. With three free seats in a row, at least one selection can be made without creating a newly isolated free seat. Across three rows, at most six seats can remain free, requiring at least six sold seats.

This uses the existing lonely-seat rule and does not change the D2 decision: selecting one of two adjacent remaining seats is blocked if it would leave the other seat isolated.

## Q7 — Appendix C second webhook signature

The signature is HMAC-SHA256 over:

`1798700300.{"event_id":"evt_1002","type":"payment.failed","payment_ref":"PAY-1002","amount":4060}`

Using secret `whsec_fullstack_test`, the resulting hexadecimal signature is:

`122db64ebf4ce33508c07469890222bfa31bc97269f8592d17cc77e9f5589b88`

This matches the Appendix C test vector and the expected signature from the implementation's signature tests.
