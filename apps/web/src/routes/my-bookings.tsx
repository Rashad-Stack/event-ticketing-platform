
import { CalendarDays, ChevronRight, LoaderCircle, Ticket } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { bookingsApi, type CustomerBooking } from "@/features/bookings/bookings.api";
import { api } from "@/lib/axios";

function formatMoney(poisha: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 2,
  }).format(poisha / 100);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-BD", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dhaka",
  }).format(new Date(value));
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    CONFIRMED: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
    PARTIALLY_REFUNDED: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    CANCELLED: "bg-muted text-muted-foreground",
    EXPIRED: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
    PENDING_PAYMENT: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  };

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${styles[status] ?? "bg-muted text-muted-foreground"}`}>
      {status.replaceAll("_", " ")}
    </span>
  );
}

export default function MyBookings() {
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);

  async function loadBookings(nextCursor?: string, append = false) {
    try {
      if (append) setLoadingMore(true);
      else setLoading(true);

      const result = await bookingsApi.list({
        limit: 10,
        ...(nextCursor ? { cursor: nextCursor } : {}),
      });

      setBookings((current) =>
        append ? [...current, ...result.items] : result.items,
      );
      setCursor(result.nextCursor);
      setHasMore(result.hasMore);
    } catch {
      toast.error("Could not load your bookings.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    void loadBookings();
  }, []);

  async function cancelBooking(booking: CustomerBooking) {
    const activeSeats = booking.seats.filter(
      (seat) => seat.status === "ACTIVE",
    );

    if (activeSeats.length === 0) return;

    const confirmed = window.confirm(
      `Cancel all ${activeSeats.length} active seat(s) for ${booking.event.name}?`,
    );

    if (!confirmed) return;

    try {
      setCancelling(booking.id);

      await api.patch(`/bookings/${booking.id}/cancel`, {
        seatIds: activeSeats.map((seat) => seat.seatId),
      });

      toast.success("Cancellation request completed.");
      await loadBookings();
    } catch (error) {
      toast.error(
        "Could not cancel this booking. Check its status and the event cancellation rules.",
      );
    } finally {
      setCancelling(null);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <LoaderCircle className="size-7 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <main className="container mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My bookings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          View your event tickets, payments, and booking history.
        </p>
      </div>

      {bookings.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <Ticket className="mx-auto size-10 text-muted-foreground" />
          <h2 className="mt-4 font-semibold">No bookings yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Find an event and reserve your seats.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Explore events
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const activeSeats = booking.seats.filter(
              (seat) => seat.status === "ACTIVE",
            );
            const payment = booking.payments[0];

            const canCancel =
              ["CONFIRMED", "PARTIALLY_REFUNDED"].includes(booking.status) &&
              activeSeats.length > 0;

            return (
              <article
                key={booking.id}
                className="space-y-4 rounded-xl border bg-card p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">
                      {booking.event.name}
                    </h2>
                    <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                      <CalendarDays className="size-4" />
                      {formatDate(booking.event.startsAt)}
                    </p>
                  </div>
                  <StatusBadge status={booking.status} />
                </div>

                <div className="grid gap-4 border-y py-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Seats</p>
                    <p className="mt-1 font-medium">
                      {booking.seats.map((seat) => seat.seat.label).join(", ")}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-muted-foreground">Payment</p>
                    <p className="mt-1 font-medium">
                      {payment?.status ?? "Not available"}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-muted-foreground">Total paid / payable</p>
                    <p className="mt-1 font-semibold">
                      {formatMoney(booking.totalPoisha)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Booked {formatDate(booking.createdAt)}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {canCancel && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={cancelling === booking.id}
                        onClick={() => void cancelBooking(booking)}
                      >
                        {cancelling === booking.id
                          ? "Cancelling..."
                          : "Cancel active seats"}
                      </Button>
                    )}

                    <Link
                      to={`/bookings/${booking.id}`}
                      className="inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
                    >
                      Details <ChevronRight className="ml-1 size-4" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}

          {hasMore && cursor && (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                disabled={loadingMore}
                onClick={() => void loadBookings(cursor, true)}
              >
                {loadingMore ? "Loading..." : "Load more bookings"}
              </Button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
