import { ArrowLeft, CalendarDays, MapPin, Ticket } from "lucide-react";
import { Link, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { useEventQuery } from "@/features/events/events.queries";
import { SeatMap } from "@/features/holds/seat-map";

function formatPrice(pricePoisha: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 0,
  }).format(pricePoisha / 100);
}

function formatDate(date: string, timezone: string) {
  return new Intl.DateTimeFormat("en-BD", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(date));
}

export default function EventDetails() {
  const { eventId } = useParams<{ eventId: string }>();
  const { data: event, isPending, isError, error } =
    useEventQuery(eventId ?? "");

  if (isPending) {
    return (
      <main className="container mx-auto max-w-5xl px-4 py-12">
        <p className="text-muted-foreground">Loading event details...</p>
      </main>
    );
  }

  if (isError || !event) {
    return (
      <main className="container mx-auto max-w-5xl px-4 py-12">
        <h1 className="text-2xl font-semibold">Unable to load event</h1>
        <p className="mt-2 text-muted-foreground">
          {error instanceof Error ? error.message : "Event not found."}
        </p>
        <Button className="mt-6" onClick={() => window.history.back()}>
          Go back
        </Button>
      </main>
    );
  }

  const totalSeats = event.sectionPrices.reduce(
    (total, item) => total + item.section.seats.length,
    0,
  );

  return (
    <main className="container mx-auto max-w-5xl px-4 py-8">
      <Link
        to="/"
        className="mb-8 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={16} />
        Back to events
      </Link>

      <section className="rounded-xl border bg-card p-6 shadow-sm md:p-8">
        <div className="flex flex-col gap-4">
          <span className="w-fit rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            Published event
          </span>

          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
            {event.name}
          </h1>

          <p className="text-muted-foreground">{event.description}</p>
        </div>

        <div className="mt-8 grid gap-5 border-t pt-6 sm:grid-cols-2">
          <div className="flex items-start gap-3">
            <CalendarDays className="mt-1 text-primary" size={20} />
            <div>
              <p className="font-medium">Event date</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {formatDate(event.startsAt, event.timezone)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <MapPin className="mt-1 text-primary" size={20} />
            <div>
              <p className="font-medium">{event.venue.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {event.venue.address}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-4 border-t pt-6">
          <div>
            <p className="text-sm text-muted-foreground">Available sections</p>
            <p className="mt-1 text-2xl font-bold">
              {event.sectionPrices.length}
            </p>
          </div>

          <div>
            <p className="text-sm text-muted-foreground">Total seats</p>
            <p className="mt-1 text-2xl font-bold">{totalSeats}</p>
          </div>
        </div>
      </section>

      <section className="mt-10">
        <div className="mb-5">
          <h2 className="text-2xl font-bold">Ticket sections</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose a section to see its ticket pricing.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {event.sectionPrices.map((item) => (
            <article
              key={item.section.id}
              className="rounded-xl border bg-card p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold">{item.section.name}</h3>
                <Ticket size={20} className="text-primary" />
              </div>

              <p className="mt-4 text-2xl font-bold">
                {formatPrice(item.pricePoisha)}
              </p>

              <p className="mt-2 text-sm text-muted-foreground">
                Section {item.section.code}
              </p>

              <p className="mt-1 text-sm text-muted-foreground">
                {item.section.seats.length} seats
              </p>
            </article>
          ))}
        </div>
      </section>
      <SeatMap
        eventId={event.id}
        sections={event.sectionPrices}
      />
    </main>
  );
}