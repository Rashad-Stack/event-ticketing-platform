# Performance Report

## 1. Test environment

- Database: PostgreSQL 16.16
- Dataset: 200,000 paid bookings
- Related records: 200,000 booking seats, 200,000 payments, 200,000 tickets
- Test event: `40000000-0000-4000-8000-000000000001`
- HTTP server: NestJS
- Benchmark method: five sequential HTTP requests per report endpoint
- Target: each report endpoint under 300 ms

The performance dataset was seeded and database row counts were verified before benchmarking.

## 2. HTTP benchmark results

All measurements below are in seconds.

| Report endpoint | Run 1 | Run 2 | Run 3 | Run 4 | Run 5 | Average | Result |
|---|---:|---:|---:|---:|---:|---:|---|
| Daily revenue | 0.175483 | 0.140208 | 0.123606 | 0.128177 | 0.122328 | 0.137960 | PASS |
| Section occupancy | 0.248685 | 0.156977 | 0.145703 | 0.143844 | 0.142287 | 0.167699 | PASS |
| Booking list | 0.086800 | 0.108173 | 0.071016 | 0.071384 | 0.072094 | 0.081893 | PASS |

All requests returned HTTP 200. Every measured request completed under the 300 ms target.

These are local sequential benchmark measurements, not a concurrent load test.

## 3. Slowest query: section occupancy

The original section occupancy query joined sections, seats, booking seats, and bookings, then used `COUNT(DISTINCT ...)` to calculate capacity and sold seats.

### Before optimization

Original execution plan:

- Execution time: 368.150 ms
- Shared buffers hit: 9,762
- Temporary blocks read: 11,524
- Temporary blocks written: 11,530
- The plan used an external merge sort requiring approximately 17,248 kB of disk space.
- The query processed 200,000 booking-seat records and used distinct aggregation across joined records.

The expensive join and distinct aggregation caused temporary disk I/O and increased execution time.

### Optimization

The query was rewritten into separate logical calculations:

1. `event_sections` selects the event's configured sections.
2. `capacities` counts physical seats by section.
3. `sold` counts active seats belonging to confirmed or partially refunded bookings.
4. The final query combines these small grouped results with the event sections.

This avoids calculating capacity and sold-seat counts through one large multi-join aggregation.

No new database indexes were added for this optimization.

### After optimization

Measured with:

`EXPLAIN (ANALYZE, BUFFERS)`

- Execution time: 264.548 ms
- Shared buffers hit: 9,934
- Temporary blocks read: 6,387
- Temporary blocks written: 6,387
- Final result: 4 section rows.
- The final sort used in-memory quicksort.

The query still scans the 200,000-row Booking and BookingSeat datasets and still spills temporary data during hash joins. However, it no longer performs the original external merge sort.

### Before/after comparison

| Metric | Before | After |
|---|---:|---:|
| Execution time | 368.150 ms | 264.548 ms |
| Temporary blocks read | 11,524 | 6,387 |
| Temporary blocks written | 11,530 | 6,387 |
| Result rows | 4 | 4 |

Execution-plan time improved by approximately 28.1%.

The five HTTP measurements for the optimized endpoint averaged approximately 167.70 ms. All five were below the 300 ms requirement.

The execution-plan measurement and HTTP benchmark measure different things: the former measures PostgreSQL execution, while the latter includes the HTTP request and application overhead.

## 4. Other report queries

The daily revenue endpoint averaged approximately 137.96 ms across five requests.

The booking list endpoint averaged approximately 81.89 ms across five requests. It uses cursor pagination rather than offset pagination, avoiding increasingly expensive deep-page offsets.

The section refund aggregation was separately inspected and had an execution time of approximately 0.033 ms on the available test data. The performance dataset contained no meaningful refund volume, so this measurement should not be treated as a high-volume refund benchmark.

## 5. Query count and pagination

The booking list uses a bounded page size and cursor-based pagination. It fetches at most `limit + 1` rows to determine whether another page exists.

The report service uses grouped SQL queries rather than issuing one query per returned section or booking. Integration tests cover cursor pagination and report filtering.

## 6. Limitations and next improvements

- The HTTP benchmarks are sequential and do not represent 20,000 concurrent users.
- The occupancy query still performs sequential scans and temporary hash-join I/O on the large dataset.
- A future optimization could investigate a covering index for the event/status columns on BookingSeat and a more selective join strategy, but any index must be justified with another EXPLAIN ANALYZE comparison.
- The current implementation meets the assessment's measured 300 ms endpoint target, so further database changes were deferred to avoid unnecessary risk.
