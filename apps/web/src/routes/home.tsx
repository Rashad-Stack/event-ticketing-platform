import { CalendarDays, MapPin, Ticket } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { useEventsQuery } from "@/features/events/events.queries";

function formatPrice(pricePoisha: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 0,
  }).format(pricePoisha / 100);
}

function formatEventDate(date: string, timezone: string) {
  return new Intl.DateTimeFormat("en-BD", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(date));
}

export default function Home() {
  const { data: events, isPending, isError, error, refetch } =
    useEventsQuery();

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="container mx-auto max-w-7xl space-y-8 px-4 py-10">
        <section className="space-y-4">
          <p className="text-sm font-medium uppercase tracking-widest text-primary">
            Discover experiences
          </p>

          <h1 className="max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">
            Find your next unforgettable event.
          </h1>

          <p className="max-w-xl text-muted-foreground">
            Discover upcoming concerts and live experiences. Choose your
            seats and secure your tickets.
          </p>
        </section>

        <section className="space-y-5">
          <div>
            <h2 className="text-2xl font-semibold">Upcoming events</h2>
            <p className="text-sm text-muted-foreground">
              Explore published events.
            </p>
          </div>

          {isPending && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <div
                  key={index}
                  className="h-64 animate-pulse rounded-lg border bg-muted/40"
                />
              ))}
            </div>
          )}

          {isError && (
            <div className="rounded-lg border p-6 text-center">
              <p className="font-medium">Unable to load events</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {error.message}
              </p>
              <Button
                className="mt-4"
                variant="outline"
                onClick={() => refetch()}
              >
                Try again
              </Button>
            </div>
          )}

          {!isPending && !isError && events?.length === 0 && (
            <div className="rounded-lg border p-10 text-center">
              <Ticket className="mx-auto mb-3 size-8 text-muted-foreground" />
              <p className="font-medium">No events available yet</p>
            </div>
          )}

          {events && events.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {events.map((event) => {
                const lowestPrice = Math.min(
                  ...event.sectionPrices.map(
                    (item) => item.pricePoisha,
                  ),
                );

                return (
                  <article
                    key={event.id}
                    className="flex flex-col rounded-lg border p-5 transition-colors hover:border-primary/50"
                  >
                    <div className="mb-4 flex size-10 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <Ticket className="size-5" />
                    </div>

                    <h3 className="text-lg font-semibold">{event.name}</h3>

                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                      {event.description}
                    </p>

                    <div className="mt-5 space-y-2 text-sm text-muted-foreground">
                      <p className="flex items-start gap-2">
                        <CalendarDays className="mt-0.5 size-4 shrink-0" />
                        {formatEventDate(event.startsAt, event.timezone)}
                      </p>

                      <p className="flex items-start gap-2">
                        <MapPin className="mt-0.5 size-4 shrink-0" />
                        <span>
                          {event.venue.name}
                          <br />
                          {event.venue.address}
                        </span>
                      </p>
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-3 border-t pt-4">
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Starting from
                        </p>
                        <p className="font-semibold">
                          {formatPrice(lowestPrice)}
                        </p>
                      </div>

                      <Button >
                        <Link to={`/events/${event.id}`}>View event</Link>
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}