
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Search,
  Ticket,
  TrendingUp,
  Users,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  reportsApi,
  type OrganizerBookingStatus,
  type OrganizerEvent,
} from "@/features/reports/reports.api";

const bookingStatuses: OrganizerBookingStatus[] = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PARTIALLY_REFUNDED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
];

function formatMoney(poisha: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 2,
  }).format(poisha / 100);
}

function formatEventDate(date: string, timezone: string) {
  return new Intl.DateTimeFormat("en-BD", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(date));
}

function formatBusinessDate(date: string) {
  return new Intl.DateTimeFormat("en-BD", {
    dateStyle: "medium",
    timeZone: "Asia/Dhaka",
  }).format(new Date(`${date}T12:00:00+06:00`));
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    CONFIRMED: "bg-green-100 text-green-800",
    PENDING_PAYMENT: "bg-yellow-100 text-yellow-800",
    PARTIALLY_REFUNDED: "bg-orange-100 text-orange-800",
    CANCELLED: "bg-red-100 text-red-800",
    EXPIRED: "bg-gray-100 text-gray-700",
    REFUNDED: "bg-purple-100 text-purple-800",
  };

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${styles[status] ?? "bg-muted text-muted-foreground"
        }`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

function ErrorMessage({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-md border border-destructive/30 p-4">
      <p className="text-sm text-destructive">{message}</p>
      <Button
        className="mt-3"
        size="sm"
        variant="outline"
        onClick={onRetry}
      >
        <RefreshCw className="mr-2 size-4" />
        Try again
      </Button>
    </div>
  );
}

export default function OrganizerDashboard() {
  const [selectedEventId, setSelectedEventId] = useState("");
  const [from, setFrom] = useState("2026-12-01");
  const [to, setTo] = useState("2026-12-27");

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<OrganizerBookingStatus | "">("");
  const [cursor, setCursor] = useState<string | undefined>();
  const [cursorHistory, setCursorHistory] = useState<
    (string | undefined)[]
  >([]);

  const {
    data: events,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["organizer", "events"],
    queryFn: reportsApi.getEvents,
  });

  const selectedEvent: OrganizerEvent | undefined = events?.find(
    (event) => event.id === selectedEventId,
  );

  const revenueQuery = useQuery({
    queryKey: ["organizer", "revenue", selectedEventId, from, to],
    queryFn: () =>
      reportsApi.getDailyRevenue(selectedEventId, from, to),
    enabled: Boolean(selectedEventId && from && to && from <= to),
  });

  const occupancyQuery = useQuery({
    queryKey: ["organizer", "occupancy", selectedEventId],
    queryFn: () => reportsApi.getSectionOccupancy(selectedEventId),
    enabled: Boolean(selectedEventId),
  });

  const bookingsQuery = useQuery({
    queryKey: [
      "organizer",
      "bookings",
      selectedEventId,
      search,
      status,
      from,
      to,
      cursor,
    ],
    queryFn: () =>
      reportsApi.getBookings(selectedEventId, {
        search: search.trim() || undefined,
        status: status || undefined,
        from: from || undefined,
        to: to || undefined,
        cursor,
        limit: 10,
      }),
    enabled: Boolean(selectedEventId),
  });

  const revenueDays = revenueQuery.data?.days ?? [];

  const revenueTotals = revenueDays.reduce(
    (totals, day) => ({
      revenue: totals.revenue + day.revenuePoisha,
      bookings: totals.bookings + day.bookingCount,
      refunds: totals.refunds + day.refundedPoisha,
    }),
    { revenue: 0, bookings: 0, refunds: 0 },
  );

  const occupancySections = occupancyQuery.data?.sections ?? [];

  const totalCapacity = occupancySections.reduce(
    (sum, section) => sum + section.capacity,
    0,
  );

  const totalSeatsSold = occupancySections.reduce(
    (sum, section) => sum + section.seatsSold,
    0,
  );

  const overallOccupancy =
    totalCapacity > 0
      ? (totalSeatsSold / totalCapacity) * 100
      : 0;

  function resetBookingPagination() {
    setCursor(undefined);
    setCursorHistory([]);
  }

  function handleEventChange(eventId: string) {
    setSelectedEventId(eventId);
    resetBookingPagination();
  }

  function handleNextPage() {
    const nextCursor = bookingsQuery.data?.nextCursor;

    if (!nextCursor) return;

    setCursorHistory((history) => [...history, cursor]);
    setCursor(nextCursor);
  }

  function handlePreviousPage() {
    if (cursorHistory.length === 0) return;

    const previous = cursorHistory[cursorHistory.length - 1];

    setCursorHistory((history) => history.slice(0, -1));
    setCursor(previous);
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="container mx-auto max-w-7xl space-y-8 px-4 py-8">
        <section>
          <p className="text-sm font-medium uppercase tracking-widest text-primary">
            Organizer workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">
            Dashboard
          </h1>
          <p className="mt-2 text-muted-foreground">
            Monitor event performance, revenue and customer bookings.
          </p>
        </section>

        {isPending && (
          <div className="flex items-center gap-2 py-10 text-muted-foreground">
            <LoaderCircle className="size-5 animate-spin" />
            Loading your events...
          </div>
        )}

        {isError && (
          <section className="rounded-lg border p-6">
            <h2 className="font-semibold">Unable to load your events</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {error.message}
            </p>
            <Button
              className="mt-4"
              variant="outline"
              onClick={() => refetch()}
            >
              Try again
            </Button>
          </section>
        )}

        {events && events.length === 0 && (
          <section className="rounded-lg border p-8 text-center">
            <CalendarDays className="mx-auto size-8 text-muted-foreground" />
            <h2 className="mt-3 font-semibold">No events yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Events you organize will appear here.
            </p>
          </section>
        )}

        {events && events.length > 0 && (
          <>
            <section className="space-y-4 rounded-lg border p-5">
              <div>
                <h2 className="text-lg font-semibold">Select an event</h2>
                <p className="text-sm text-muted-foreground">
                  Only events belonging to your organizer account are shown.
                </p>
              </div>

              <select
                value={selectedEventId}
                onChange={(event) => handleEventChange(event.target.value)}
                className="h-10 w-full rounded-md border bg-background px-3 text-sm sm:max-w-xl"
              >
                <option value="">Choose an event</option>
                {events.map((event) => (
                  <option key={event.id} value={event.id}>
                    {event.name} ({event.status})
                  </option>
                ))}
              </select>

              {selectedEvent && (
                <div className="space-y-2 border-t pt-4 text-sm">
                  <h3 className="font-semibold">{selectedEvent.name}</h3>
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <CalendarDays className="size-4" />
                    {formatEventDate(
                      selectedEvent.startsAt,
                      selectedEvent.timezone,
                    )}
                  </p>
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="size-4" />
                    {selectedEvent.venue.name},{" "}
                    {selectedEvent.venue.address ?? "Address unavailable"}
                  </p>
                </div>
              )}
            </section>

            {selectedEvent && (
              <>
                <section className="space-y-4 rounded-lg border p-5">
                  <div>
                    <h2 className="text-lg font-semibold">
                      Report date range
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Revenue and booking reports use Asia/Dhaka business dates.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="space-y-2 text-sm">
                      <span className="font-medium">From</span>
                      <input
                        type="date"
                        value={from}
                        max={to}
                        onChange={(event) => {
                          setFrom(event.target.value);
                          resetBookingPagination();
                        }}
                        className="h-10 w-full rounded-md border bg-background px-3"
                      />
                    </label>

                    <label className="space-y-2 text-sm">
                      <span className="font-medium">To</span>
                      <input
                        type="date"
                        value={to}
                        min={from}
                        onChange={(event) => {
                          setTo(event.target.value);
                          resetBookingPagination();
                        }}
                        className="h-10 w-full rounded-md border bg-background px-3"
                      />
                    </label>
                  </div>
                </section>

                <section className="space-y-4">
                  <div>
                    <h2 className="text-xl font-semibold">Revenue overview</h2>
                    <p className="text-sm text-muted-foreground">
                      Payment revenue and successful refunds for the selected date range.
                    </p>
                  </div>

                  {revenueQuery.isPending && (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <LoaderCircle className="size-4 animate-spin" />
                      Loading revenue report...
                    </p>
                  )}

                  {revenueQuery.isError && (
                    <ErrorMessage
                      message={revenueQuery.error.message}
                      onRetry={() => revenueQuery.refetch()}
                    />
                  )}

                  {revenueQuery.data && (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-lg border p-5">
                          <TrendingUp className="size-5 text-muted-foreground" />
                          <p className="mt-3 text-sm text-muted-foreground">
                            Revenue
                          </p>
                          <p className="mt-1 text-2xl font-bold">
                            {formatMoney(revenueTotals.revenue)}
                          </p>
                        </div>

                        <div className="rounded-lg border p-5">
                          <Ticket className="size-5 text-muted-foreground" />
                          <p className="mt-3 text-sm text-muted-foreground">
                            Bookings
                          </p>
                          <p className="mt-1 text-2xl font-bold">
                            {revenueTotals.bookings.toLocaleString("en-BD")}
                          </p>
                        </div>

                        <div className="rounded-lg border p-5">
                          <RefreshCw className="size-5 text-muted-foreground" />
                          <p className="mt-3 text-sm text-muted-foreground">
                            Refunds paid
                          </p>
                          <p className="mt-1 text-2xl font-bold">
                            {formatMoney(revenueTotals.refunds)}
                          </p>
                        </div>

                        <div className="rounded-lg border p-5">
                          <Users className="size-5 text-muted-foreground" />
                          <p className="mt-3 text-sm text-muted-foreground">
                            Net revenue
                          </p>
                          <p className="mt-1 text-2xl font-bold">
                            {formatMoney(
                              revenueTotals.revenue - revenueTotals.refunds,
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full min-w-[650px] text-sm">
                          <thead className="bg-muted/50 text-left">
                            <tr>
                              <th className="px-4 py-3 font-medium">Business date</th>
                              <th className="px-4 py-3 text-right font-medium">
                                Bookings
                              </th>
                              <th className="px-4 py-3 text-right font-medium">
                                Revenue
                              </th>
                              <th className="px-4 py-3 text-right font-medium">
                                Refunds
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {revenueDays.map((day) => (
                              <tr key={day.date} className="border-t">
                                <td className="px-4 py-3">
                                  {formatBusinessDate(day.date)}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {day.bookingCount.toLocaleString("en-BD")}
                                </td>
                                <td className="px-4 py-3 text-right font-medium">
                                  {formatMoney(day.revenuePoisha)}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {formatMoney(day.refundedPoisha)}
                                </td>
                              </tr>
                            ))}
                            {revenueDays.length === 0 && (
                              <tr>
                                <td
                                  colSpan={4}
                                  className="px-4 py-8 text-center text-muted-foreground"
                                >
                                  No revenue data for this date range.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>

                <section className="space-y-4">
                  <div>
                    <h2 className="text-xl font-semibold">Section occupancy</h2>
                    <p className="text-sm text-muted-foreground">
                      Current seat sales and occupancy across event sections.
                    </p>
                  </div>

                  {occupancyQuery.isPending && (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <LoaderCircle className="size-4 animate-spin" />
                      Loading occupancy...
                    </p>
                  )}

                  {occupancyQuery.isError && (
                    <ErrorMessage
                      message={occupancyQuery.error.message}
                      onRetry={() => occupancyQuery.refetch()}
                    />
                  )}

                  {occupancyQuery.data && (
                    <>
                      <div className="rounded-lg border p-5">
                        <p className="text-sm text-muted-foreground">
                          Overall occupancy
                        </p>
                        <p className="mt-1 text-3xl font-bold">
                          {overallOccupancy.toFixed(2)}%
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {totalSeatsSold.toLocaleString("en-BD")} of{" "}
                          {totalCapacity.toLocaleString("en-BD")} seats sold
                        </p>
                      </div>

                      <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full min-w-[650px] text-sm">
                          <thead className="bg-muted/50 text-left">
                            <tr>
                              <th className="px-4 py-3 font-medium">Section</th>
                              <th className="px-4 py-3 text-right font-medium">
                                Capacity
                              </th>
                              <th className="px-4 py-3 text-right font-medium">
                                Sold
                              </th>
                              <th className="px-4 py-3 font-medium">Occupancy</th>
                              <th className="px-4 py-3 text-right font-medium">
                                Refunds
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {occupancySections.map((section) => (
                              <tr key={section.sectionId} className="border-t">
                                <td className="px-4 py-3 font-medium">
                                  {section.sectionName}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {section.capacity.toLocaleString("en-BD")}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {section.seatsSold.toLocaleString("en-BD")}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-3">
                                    <div className="h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-muted">
                                      <div
                                        className="h-full rounded-full bg-primary"
                                        style={{
                                          width: `${Math.min(100, Math.max(0, section.occupancyPercent))}%`,
                                        }}
                                      />
                                    </div>
                                    <span className="w-14 text-right">
                                      {section.occupancyPercent.toFixed(2)}%
                                    </span>
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {formatMoney(section.refundedPoisha)}
                                </td>
                              </tr>
                            ))}
                            {occupancySections.length === 0 && (
                              <tr>
                                <td
                                  colSpan={5}
                                  className="px-4 py-8 text-center text-muted-foreground"
                                >
                                  No section data available.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>

                <section className="space-y-4">
                  <div>
                    <h2 className="text-xl font-semibold">Customer bookings</h2>
                    <p className="text-sm text-muted-foreground">
                      Search and filter bookings for this event.
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="relative">
                      <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
                      <input
                        type="search"
                        value={search}
                        onChange={(event) => {
                          setSearch(event.target.value);
                          resetBookingPagination();
                        }}
                        placeholder="Search customer email..."
                        className="h-10 w-full rounded-md border bg-background pl-9 pr-3 text-sm"
                      />
                    </label>

                    <select
                      value={status}
                      onChange={(event) => {
                        setStatus(
                          event.target.value as OrganizerBookingStatus | "",
                        );
                        resetBookingPagination();
                      }}
                      className="h-10 rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="">All booking statuses</option>
                      {bookingStatuses.map((bookingStatus) => (
                        <option key={bookingStatus} value={bookingStatus}>
                          {bookingStatus.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </div>

                  {bookingsQuery.isPending && (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <LoaderCircle className="size-4 animate-spin" />
                      Loading bookings...
                    </p>
                  )}

                  {bookingsQuery.isError && (
                    <ErrorMessage
                      message={bookingsQuery.error.message}
                      onRetry={() => bookingsQuery.refetch()}
                    />
                  )}

                  {bookingsQuery.data && (
                    <>
                      <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full min-w-[850px] text-sm">
                          <thead className="bg-muted/50 text-left">
                            <tr>
                              <th className="px-4 py-3 font-medium">Customer</th>
                              <th className="px-4 py-3 font-medium">Status</th>
                              <th className="px-4 py-3 text-right font-medium">
                                Seats
                              </th>
                              <th className="px-4 py-3 text-right font-medium">
                                Subtotal
                              </th>
                              <th className="px-4 py-3 text-right font-medium">
                                Discount
                              </th>
                              <th className="px-4 py-3 text-right font-medium">
                                Total
                              </th>
                              <th className="px-4 py-3 font-medium">Booked</th>
                            </tr>
                          </thead>
                          <tbody>
                            {bookingsQuery.data.items.map((booking) => (
                              <tr key={booking.id} className="border-t">
                                <td className="px-4 py-3">
                                  <p className="font-medium">
                                    {booking.customer.name}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {booking.customer.email}
                                  </p>
                                </td>
                                <td className="px-4 py-3">
                                  <StatusBadge status={booking.status} />
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {booking.seatCount}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {formatMoney(booking.subtotalPoisha)}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {formatMoney(booking.discountPoisha)}
                                </td>
                                <td className="px-4 py-3 text-right font-medium">
                                  {formatMoney(booking.totalPoisha)}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {formatEventDate(
                                    booking.createdAt,
                                    selectedEvent.timezone,
                                  )}
                                </td>
                              </tr>
                            ))}
                            {bookingsQuery.data.items.length === 0 && (
                              <tr>
                                <td
                                  colSpan={7}
                                  className="px-4 py-8 text-center text-muted-foreground"
                                >
                                  No bookings match your filters.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-muted-foreground">
                          Showing {bookingsQuery.data.items.length} bookings
                        </p>
                        <div className="flex gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={cursorHistory.length === 0}
                            onClick={handlePreviousPage}
                          >
                            Previous
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!bookingsQuery.data.hasMore}
                            onClick={handleNextPage}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
