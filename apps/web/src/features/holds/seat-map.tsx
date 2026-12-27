import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { Check, Clock, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import type {
  EventSeat,
  EventSectionPrice,
} from "@/features/events/events.api";
import { eventKeys } from "@/features/events/events.queries";
import { holdsApi, type CreateHoldResponse } from "./holds.api";

interface SeatMapProps {
  eventId: string;
  sections: EventSectionPrice[];
}

interface SelectedSeat {
  seat: EventSeat;
  pricePoisha: number;
  sectionName: string;
}

interface HoldError {
  message?: string | string[];
  unavailableSeatIds?: string[];
  violations?: { message: string; seatIds?: string[]; ruleId?: string }[];
}

const MAX_SEATS = 6;

function formatPrice(pricePoisha: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 0,
  }).format(pricePoisha / 100);
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function SeatMap({ eventId, sections }: SeatMapProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [selectedSeats, setSelectedSeats] = useState<
    Map<string, SelectedSeat>
  >(new Map());

  const [isReserving, setIsReserving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [hold, setHold] = useState<CreateHoldResponse | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const idempotencyRef = useRef<{
    seatIds: string[];
    key: string;
  } | null>(null);

  const lastVersionRef = useRef(0);

  // Keep the seat map synchronized across customers and recover after reconnects.
  useEffect(() => {
    const token = sessionStorage.getItem("ticketing_access_token");

    if (!token) return;

    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let reconnectAttempts = 0;
    let stopped = false;

    const connect = () => {
      if (stopped) return;

      const serverUrl = new URL(
        import.meta.env.VITE_SERVER_URL || "http://localhost:3000",
      );
      const protocol = serverUrl.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = new URL(`${protocol}//${serverUrl.host}/ws/seat-map`);

      wsUrl.searchParams.set("eventId", eventId);
      wsUrl.searchParams.set("token", token);

      const ws = new WebSocket(wsUrl);
      socket = ws;

      ws.onopen = () => {
        console.log("[SeatMap WS] Connected:", eventId);
      };

      ws.onmessage = (message) => {
        try {
          console.log("[SeatMap WS] Received:", message.data);

          const data = JSON.parse(message.data as string) as {
            type: string;
            version?: number;
            eventId?: string;
          };

          if (data.eventId !== eventId) return;

          if (data.type === "snapshot") {
            lastVersionRef.current = data.version ?? 0;
            reconnectAttempts = 0;

            void queryClient.refetchQueries({
              queryKey: eventKeys.detail(eventId),
              exact: true,
            });
            return;
          }

          if (
            data.type === "seat-map-updated" &&
            typeof data.version === "number"
          ) {
            const missedMessages =
              data.version > lastVersionRef.current + 1;

            lastVersionRef.current = Math.max(
              lastVersionRef.current,
              data.version,
            );

            void queryClient.refetchQueries({
              queryKey: eventKeys.detail(eventId),
              exact: true,
            });

            if (missedMessages) {
              console.warn(
                "[SeatMap WS] Missed updates; refreshing seat map.",
              );
            }
          }

          if (data.type === "error") {
            console.error("[SeatMap WS] Server error:", message.data);
          }
        } catch {
          console.error("[SeatMap WS] Could not process message.");
        }
      };

      ws.onclose = (event) => {
        console.warn(
          "[SeatMap WS] Disconnected:",
          event.code,
          event.reason,
        );

        if (stopped) return;

        const delay = Math.min(1000 * 2 ** reconnectAttempts, 15000);
        reconnectAttempts += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        console.error("[SeatMap WS] Connection error.");
        // Let onclose handle reconnection.
      };
    };

    connect();

    return () => {
      stopped = true;

      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }

      socket?.close();
    };
  }, [eventId, queryClient]);

  const selectedTotal = useMemo(
    () =>
      Array.from(selectedSeats.values()).reduce(
        (total, item) => total + item.pricePoisha,
        0,
      ),
    [selectedSeats],
  );

  // Restore an active booking or an unexpired hold.
  useEffect(() => {
    const holdStorageKey = `ticketing_hold_${eventId}`;
    const bookingStorageKey = `ticketing_booking_${eventId}`;
    const bookingIdempotencyKey = `ticketing_booking_key_${eventId}`;

    const savedBooking = sessionStorage.getItem(bookingStorageKey);

    if (savedBooking) {
      try {
        const booking = JSON.parse(savedBooking) as {
          status?: string;
          expiresAt?: string;
        };

        const expiresAt = booking.expiresAt
          ? new Date(booking.expiresAt).getTime()
          : 0;

        const activePendingBooking =
          booking.status === "PENDING_PAYMENT" &&
          Number.isFinite(expiresAt) &&
          expiresAt > Date.now();

        if (activePendingBooking) {
          sessionStorage.removeItem(holdStorageKey);
          setHold(null);
          setRemainingSeconds(0);
          return;
        }
      } catch {
        // Invalid saved booking: clear it and allow a fresh reservation.
      }

      // Expired or completed booking must not block another reservation.
      sessionStorage.removeItem(bookingStorageKey);
      sessionStorage.removeItem(bookingIdempotencyKey);
    }

    const savedHold = sessionStorage.getItem(holdStorageKey);

    if (!savedHold) {
      setHold(null);
      setRemainingSeconds(0);
      return;
    }

    try {
      const parsed = JSON.parse(savedHold) as CreateHoldResponse;

      if (new Date(parsed.expiresAt).getTime() > Date.now()) {
        setHold(parsed);
      } else {
        sessionStorage.removeItem(holdStorageKey);
        setHold(null);
        setRemainingSeconds(0);
      }
    } catch {
      sessionStorage.removeItem(holdStorageKey);
      setHold(null);
      setRemainingSeconds(0);
    }
  }, [eventId]);

  // Countdown uses the server-provided expiry timestamp.
  useEffect(() => {
    if (!hold) return;

    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(hold.expiresAt).getTime() - Date.now()) / 1000),
      );

      setRemainingSeconds(remaining);

      if (remaining === 0) {
        sessionStorage.removeItem(`ticketing_hold_${eventId}`);
        setHold(null);
        void queryClient.invalidateQueries({
          queryKey: eventKeys.detail(eventId),
        });
      }
    };

    updateCountdown();

    const interval = window.setInterval(updateCountdown, 1000);

    return () => window.clearInterval(interval);
  }, [eventId, hold, queryClient]);

  function toggleSeat(
    seat: EventSeat,
    pricePoisha: number,
    sectionName: string,
  ) {
    if (seat.availability !== "AVAILABLE" || hold || isReserving) return;

    setErrorMessage("");

    setSelectedSeats((current) => {
      const next = new Map(current);

      if (next.has(seat.id)) {
        next.delete(seat.id);
        return next;
      }

      if (next.size >= MAX_SEATS) return current;

      next.set(seat.id, { seat, pricePoisha, sectionName });
      return next;
    });
  }

  async function reserveSeats() {
    if (selectedSeats.size === 0 || isReserving || hold) return;

    const seatIds = Array.from(selectedSeats.keys()).sort();

    const previousAttempt = idempotencyRef.current;

    const idempotencyKey =
      previousAttempt &&
        JSON.stringify(previousAttempt.seatIds) === JSON.stringify(seatIds)
        ? previousAttempt.key
        : crypto.randomUUID();

    idempotencyRef.current = {
      seatIds,
      key: idempotencyKey,
    };

    setIsReserving(true);
    setErrorMessage("");

    try {
      const result = await holdsApi.create(
        { eventId, seatIds },
        idempotencyKey,
      );

      setHold(result);
      sessionStorage.setItem(
        `ticketing_hold_${eventId}`,
        JSON.stringify(result),
      );

      setSelectedSeats(new Map());

      await queryClient.invalidateQueries({
        queryKey: eventKeys.detail(eventId),
      });

      navigate(`/checkout/${eventId}`);
    } catch (error) {
      if (axios.isAxiosError<HoldError>(error)) {
        const data = error.response?.data;

        if (data?.unavailableSeatIds?.length) {
          const unavailable = new Set(data.unavailableSeatIds);

          setSelectedSeats((current) => {
            const next = new Map(current);

            for (const seatId of unavailable) {
              next.delete(seatId);
            }

            return next;
          });

          setErrorMessage(
            `These seats are no longer available: ${data.unavailableSeatIds
              .map(
                (id) =>
                  Array.from(selectedSeats.values()).find(
                    (item) => item.seat.id === id,
                  )?.seat.label ?? id,
              )
              .join(", ")}. Please select replacement seats.`,
          );
        } else if (data?.violations?.length) {
          setErrorMessage(
            data.violations.map((item) => item.message).join(" "),
          );
        } else if (Array.isArray(data?.message)) {
          setErrorMessage(data.message.join(", "));
        } else {
          setErrorMessage(
            data?.message ??
            error.message ??
            "Unable to reserve your seats. Please try again.",
          );
        }
      } else {
        setErrorMessage("An unexpected error occurred. Please try again.");
      }
    } finally {
      setIsReserving(false);
    }
  }

  return (
    <section className="mt-10 rounded-xl border bg-card p-4 shadow-sm md:p-6">
      <div>
        <h2 className="text-2xl font-bold">Choose your seats</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Select up to {MAX_SEATS} seats. You can choose seats from different
          sections.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <Legend color="bg-muted border" label="Available" />
        <Legend color="bg-primary border-primary" label="Selected" />
        <Legend color="bg-amber-500 border-amber-500" label="Held" />
        <Legend color="bg-destructive border-destructive" label="Sold" />
      </div>

      <div className="my-8 rounded-lg border bg-muted/40 px-4 py-3 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Stage
        </p>
      </div>

      <div className="space-y-8">
        {sections.map(({ section, pricePoisha }) => {
          const rows = new Map<string, EventSeat[]>();

          for (const seat of section.seats) {
            const row = rows.get(seat.row) ?? [];
            row.push(seat);
            rows.set(seat.row, row);
          }

          return (
            <div key={section.id}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  {section.name} ({section.code})
                </h3>
                <span className="text-sm text-muted-foreground">
                  {formatPrice(pricePoisha)} / seat
                </span>
              </div>

              <div className="overflow-x-auto pb-2">
                <div className="mx-auto w-fit min-w-full space-y-3">
                  {Array.from(rows.entries()).map(([rowName, seats]) => (
                    <div
                      key={rowName}
                      className="flex min-w-max items-center justify-center gap-2"
                    >
                      <span className="w-6 text-xs font-medium text-muted-foreground">
                        {rowName}
                      </span>

                      {seats
                        .sort((a, b) => a.number - b.number)
                        .map((seat) => {
                          const selected = selectedSeats.has(seat.id);
                          const unavailable =
                            seat.availability !== "AVAILABLE" || Boolean(hold);

                          const statusClass = selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : seat.availability === "SOLD"
                              ? "cursor-not-allowed border-destructive bg-destructive text-white opacity-70"
                              : seat.availability === "HELD"
                                ? "cursor-not-allowed border-amber-500 bg-amber-500 text-white opacity-80"
                                : "border-border bg-background hover:border-primary hover:bg-primary/10";

                          return (
                            <button
                              key={seat.id}
                              type="button"
                              disabled={unavailable || isReserving}
                              aria-label={`${section.name}, seat ${seat.label}, ${selected
                                ? "selected"
                                : seat.availability?.toLowerCase() ??
                                "available"
                                }`}
                              aria-pressed={selected}
                              onClick={() =>
                                toggleSeat(seat, pricePoisha, section.name)
                              }
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed ${statusClass}`}
                              title={`${seat.label} — ${selected
                                ? "Selected"
                                : seat.availability ?? "AVAILABLE"
                                }`}
                            >
                              {selected ? <Check size={15} /> : seat.number}
                            </button>
                          );
                        })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      )}

      {hold && remainingSeconds > 0 && (
        <div className="mt-6 rounded-lg border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-center gap-2 font-semibold text-primary">
            <Clock size={18} />
            Seats reserved successfully
          </div>
          <p className="mt-2 text-sm">
            Your reservation expires in{" "}
            <strong>{formatTime(remainingSeconds)}</strong>.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Hold ID: {hold.holdId}
          </p>
        </div>
      )}

      {!hold && (
        <div className="mt-8 rounded-lg border-t pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                Selected seats ({selectedSeats.size}/{MAX_SEATS})
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {Array.from(selectedSeats.values())
                  .map((item) => item.seat.label)
                  .join(", ") || "No seats selected"}
              </p>
            </div>

            <p className="text-xl font-bold">{formatPrice(selectedTotal)}</p>
          </div>

          <button
            type="button"
            onClick={reserveSeats}
            disabled={selectedSeats.size === 0 || isReserving}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isReserving ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Reserving seats...
              </>
            ) : (
              "Reserve selected seats"
            )}
          </button>
        </div>
      )}
    </section>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={`h-3 w-3 rounded-sm border ${color}`} />
      {label}
    </span>
  );
}
