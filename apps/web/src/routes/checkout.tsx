
import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  LoaderCircle,
  Ticket,
  XCircle,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import {
  bookingsApi,
  type CreateBookingResponse,
} from "@/features/bookings/bookings.api";
import type { EventSeat } from "@/features/events/events.api";
import {
  eventKeys,
  useEventQuery,
} from "@/features/events/events.queries";
import type { CreateHoldResponse } from "@/features/holds/holds.api";
import {
  paymentsApi,
  type FakePaymentAction,
  type FakePaymentResponse,
} from "@/features/payments/payments.api";

const ACTIONS: {
  value: FakePaymentAction;
  label: string;
  description: string;
}[] = [
    {
      value: "SUCCEED",
      label: "Successful payment",
      description: "Simulate a normal successful payment.",
    },
    {
      value: "FAIL",
      label: "Failed payment",
      description: "Simulate a failed payment.",
    },
    {
      value: "SUCCEED_DUPLICATE",
      label: "Duplicate webhook",
      description: "Deliver the same successful webhook three times.",
    },
    {
      value: "SUCCEED_LATE",
      label: "Late payment",
      description: "Simulate payment arriving after the hold expires.",
    },
  ];

function formatMoney(poisha: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(poisha / 100);
}

function formatCountdown(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;

  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function getPaymentMessage(response: FakePaymentResponse) {
  const result = response.result;
  const details = JSON.stringify(result).toLowerCase();

  if (
    details.includes("refund_pending") ||
    details.includes("late_payment") ||
    details.includes("unavailable") ||
    details.includes("sold")
  ) {
    return {
      title: "Payment received, but seats are no longer available",
      description:
        "The booking was not confirmed. The backend has recorded the late payment for refund processing.",
      success: false,
    };
  }

  if (response.action === "FAIL") {
    return {
      title: "Payment failed",
      description:
        "Your payment was not completed. Check the booking status before trying again.",
      success: false,
    };
  }

  if (
    details.includes("confirmed") ||
    details.includes("succeeded") ||
    details.includes("duplicate")
  ) {
    return {
      title: "Payment processed",
      description:
        response.deliveries > 1
          ? "The duplicate webhook deliveries were processed safely."
          : "The payment webhook was processed successfully.",
      success: true,
    };
  }

  return {
    title: "Payment response received",
    description:
      "Check the payment result and booking status below.",
    success: false,
  };
}

export default function Checkout() {
  const { eventId = "" } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { data: event, isPending: eventPending } = useEventQuery(eventId);

  const [hold, setHold] = useState<CreateHoldResponse | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [coupon, setCoupon] = useState("");
  const [booking, setBooking] = useState<CreateBookingResponse | null>(null);
  const [paymentResult, setPaymentResult] =
    useState<FakePaymentResponse | null>(null);
  const [isCreatingBooking, setIsCreatingBooking] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const holdStorageKey = `ticketing_hold_${eventId}`;
  const bookingStorageKey = `ticketing_booking_${eventId}`;

  // Restore the hold and any booking already created for it.
  useEffect(() => {
    if (!isAuthenticated) {
      navigate("/login", { replace: true });
      return;
    }

    try {
      const savedHold = sessionStorage.getItem(holdStorageKey);
      const savedBooking = sessionStorage.getItem(bookingStorageKey);

      if (savedHold) {
        const parsed = JSON.parse(savedHold) as CreateHoldResponse;

        if (new Date(parsed.expiresAt).getTime() > Date.now()) {
          setHold(parsed);
        } else {
          setErrorMessage("Your seat hold has expired.");
          sessionStorage.removeItem(holdStorageKey);
        }
      }

      if (savedBooking) {
        setBooking(JSON.parse(savedBooking) as CreateBookingResponse);
      }
    } catch {
      sessionStorage.removeItem(holdStorageKey);
      sessionStorage.removeItem(bookingStorageKey);
      setErrorMessage("Unable to restore your checkout. Please return to the event.");
    }
  }, [isAuthenticated, navigate, holdStorageKey, bookingStorageKey]);


  // Countdown continues from the booking expiry after checkout creation.
  useEffect(() => {
    const expiresAt =
      booking?.status === "PENDING_PAYMENT"
        ? booking.expiresAt
        : !booking
          ? hold?.expiresAt
          : null;

    if (!expiresAt) {
      setRemainingSeconds(0);
      return;
    }

    const update = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000),
      );

      setRemainingSeconds(remaining);

      if (remaining === 0) {
        setErrorMessage(
          booking
            ? "Your payment window has expired. Your booking may no longer be payable."
            : "Your seat hold has expired. Please select your seats again.",
        );

        if (!booking) {
          sessionStorage.removeItem(holdStorageKey);
          setHold(null);
        }
      }
    };

    update();

    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [hold, booking, holdStorageKey]);


  const selectedSeats = useMemo(() => {
    if (!event || !hold) return [];

    const seatMap = new Map<
      string,
      { seat: EventSeat; sectionName: string }
    >();

    for (const item of event.sectionPrices) {
      for (const seat of item.section.seats) {
        seatMap.set(seat.id, {
          seat,
          sectionName: item.section.name,
        });
      }
    }

    return hold.seatIds.map((seatId) => ({
      seatId,
      ...seatMap.get(seatId),
    }));
  }, [event, hold]);

  async function createBooking() {
    if (!hold || isCreatingBooking || booking) return;

    const keyStorageKey = `ticketing_booking_key_${eventId}`;
    let idempotencyKey = sessionStorage.getItem(keyStorageKey);

    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
      sessionStorage.setItem(keyStorageKey, idempotencyKey);
    }

    setIsCreatingBooking(true);
    setErrorMessage("");

    try {
      const result = await bookingsApi.create(
        {
          holdId: hold.holdId,
          ...(coupon.trim() ? { coupon: coupon.trim() } : {}),
        },
        idempotencyKey,
      );

      setBooking(result);
      sessionStorage.setItem(bookingStorageKey, JSON.stringify(result));

      // The hold has now been converted into a booking.
      sessionStorage.removeItem(holdStorageKey);

      toast.success("Booking created. Continue to payment.");
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message
        : error instanceof Error
          ? error.message
          : "Unable to create booking.";

      setErrorMessage(
        Array.isArray(message) ? message.join(", ") : String(message),
      );
    } finally {
      setIsCreatingBooking(false);
    }
  }

  async function pay(action: FakePaymentAction) {
    if (!booking || isPaying) return;

    setIsPaying(true);
    setErrorMessage("");

    try {
      const result = await paymentsApi.simulate(booking.bookingId, action);
      setPaymentResult(result);

      // Refresh event availability after the webhook has been processed.
      await queryClient.invalidateQueries({
        queryKey: eventKeys.detail(eventId),
      });

      const message = getPaymentMessage(result);

      if (message.success) {
        toast.success(message.title);
      } else {
        toast.error(message.title);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Payment request failed.",
      );
    } finally {
      setIsPaying(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <main className="container mx-auto max-w-3xl px-4 py-12">
        <p>Redirecting to login...</p>
      </main>
    );
  }

  if (eventPending) {
    return (
      <main className="container mx-auto max-w-3xl px-4 py-12">
        <p className="text-muted-foreground">Loading checkout...</p>
      </main>
    );
  }

  if (!event) {
    return (
      <main className="container mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-2xl font-semibold">Event not found</h1>
        <Link to="/" className="mt-4 inline-block text-primary underline">
          Return to events
        </Link>
      </main>
    );
  }

  const paymentMessage = paymentResult
    ? getPaymentMessage(paymentResult)
    : null;

  return (
    <main className="container mx-auto max-w-4xl px-4 py-8 pb-16">
      <Link
        to={`/events/${eventId}`}
        className="mb-8 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={16} />
        Back to event
      </Link>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">Checkout</h1>
        <p className="mt-2 text-muted-foreground">
          Review your seats and complete your booking.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="rounded-xl border bg-card p-5">
            <div className="flex items-start gap-3">
              <Ticket className="mt-1 text-primary" size={22} />
              <div>
                <h2 className="text-lg font-semibold">{event.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {event.venue.name}
                </p>
              </div>
            </div>

            <div className="mt-5 border-t pt-4">
              <h3 className="font-semibold">
                Selected seats ({hold?.seatIds.length ?? 0})
              </h3>

              {selectedSeats.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {selectedSeats.map((item) => (
                    <div
                      key={item.seatId}
                      className="flex items-center justify-between text-sm"
                    >
                      <span>
                        {item.sectionName} · Seat {item.seat?.label ?? "Unknown"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  No active seat hold found.
                </p>
              )}
            </div>

            {hold && !booking && remainingSeconds > 0 && (
              <div className="mt-5 flex items-center gap-3 rounded-lg bg-primary/10 p-3 text-sm">
                <Clock className="text-primary" size={20} />
                <div>
                  <p className="font-semibold">Seats temporarily reserved</p>
                  <p className="text-muted-foreground">
                    Time remaining: {formatCountdown(remainingSeconds)}
                  </p>
                </div>
              </div>
            )}
          </section>

          {!booking && hold && remainingSeconds > 0 && (
            <section className="rounded-xl border bg-card p-5">
              <h2 className="text-lg font-semibold">Promotion code</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Enter a coupon code if you have one.
              </p>
              <input
                value={coupon}
                onChange={(event) => setCoupon(event.target.value.toUpperCase())}
                placeholder="e.g. STAGE15"
                maxLength={40}
                className="mt-4 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </section>
          )}

          {booking && (
            <section className="rounded-xl border bg-card p-5">
              <h2 className="text-lg font-semibold">Payment</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                This assessment uses a fake payment gateway. No real payment
                details are required.
              </p>

              {booking.status === "PENDING_PAYMENT" && !paymentResult && (
                <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
                  <div className="flex items-center gap-2 font-semibold">
                    <Clock size={18} className="text-amber-600" />
                    Payment deadline
                  </div>

                  {remainingSeconds > 0 ? (
                    <p className="mt-2 text-sm">
                      Complete payment within{" "}
                      <strong>{formatCountdown(remainingSeconds)}</strong>.
                    </p>
                  ) : (
                    <p className="mt-2 text-sm text-destructive">
                      Your payment window has expired.
                    </p>
                  )}
                </div>
              )}

              {!paymentResult && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {ACTIONS.map((action) => (
                    <Button
                      key={action.value}
                      variant="outline"
                      className="h-auto justify-start whitespace-normal p-4 text-left"
                      disabled={
                        isPaying ||
                        booking.status !== "PENDING_PAYMENT" ||
                        remainingSeconds <= 0
                      }
                      onClick={() => void pay(action.value)}
                    >
                      <span>
                        <span className="block font-semibold">
                          {action.label}
                        </span>
                        <span className="mt-1 block text-xs font-normal text-muted-foreground">
                          {action.description}
                        </span>
                      </span>
                    </Button>
                  ))}
                </div>
              )}

              {isPaying && (
                <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle size={18} className="animate-spin" />
                  Processing payment...
                </div>
              )}

              {paymentResult && paymentMessage && (
                <div className="mt-5 rounded-lg border p-4">
                  <div className="flex items-center gap-2 font-semibold">
                    {paymentMessage.success ? (
                      <CheckCircle2 className="text-green-600" size={20} />
                    ) : (
                      <XCircle className="text-destructive" size={20} />
                    )}
                    {paymentMessage.title}
                  </div>

                  <p className="mt-2 text-sm text-muted-foreground">
                    {paymentMessage.description}
                  </p>

                  <p className="mt-3 text-xs text-muted-foreground">
                    Action: {paymentResult.action} · Webhook deliveries:{" "}
                    {paymentResult.deliveries}
                  </p>

                  <pre className="mt-3 max-h-48 overflow-auto rounded-md bg-muted p-3 text-xs">
                    {JSON.stringify(paymentResult.result, null, 2)}
                  </pre>

                  <Button
                    className="mt-4 w-full"
                    variant="outline"
                    onClick={() => navigate("/")}
                  >
                    Return to events
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="h-fit rounded-xl border bg-card p-5">
          <h2 className="text-lg font-semibold">Price summary</h2>

          {booking ? (
            <div className="mt-5 space-y-3 text-sm">
              <PriceRow
                label="Subtotal"
                value={formatMoney(booking.subtotalPoisha)}
              />
              <PriceRow
                label="Discount"
                value={`−${formatMoney(booking.discountPoisha)}`}
                discount
              />
              <PriceRow
                label="Service fee"
                value={formatMoney(booking.feePoisha)}
              />
              <PriceRow
                label="VAT (5%)"
                value={formatMoney(booking.vatPoisha)}
              />
              <div className="border-t pt-4">
                <PriceRow
                  label="Total payable"
                  value={formatMoney(booking.totalPoisha)}
                  strong
                />
              </div>

              <p className="pt-2 text-xs text-muted-foreground">
                Booking reference: {booking.bookingId}
              </p>
              <p className="text-xs text-muted-foreground">
                Payment status: {booking.paymentStatus}
              </p>
            </div>
          ) : (
            <div className="mt-5">
              <p className="text-sm text-muted-foreground">
                Your final price, including discounts, service fee and VAT,
                will appear after booking creation.
              </p>

              <Button
                className="mt-5 w-full"
                disabled={
                  !hold ||
                  remainingSeconds <= 0 ||
                  isCreatingBooking ||
                  selectedSeats.length !== hold.seatIds.length
                }
                onClick={() => void createBooking()}
              >
                {isCreatingBooking ? (
                  <>
                    <LoaderCircle size={17} className="mr-2 animate-spin" />
                    Creating booking...
                  </>
                ) : (
                  <>
                    <CreditCard size={17} className="mr-2" />
                    Continue to payment
                  </>
                )}
              </Button>
            </div>
          )}
        </aside>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      )}
    </main>
  );
}

function PriceRow({
  label,
  value,
  discount = false,
  strong = false,
}: {
  label: string;
  value: string;
  discount?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-bold" : "text-muted-foreground"}>
        {label}
      </span>
      <span
        className={
          strong
            ? "text-lg font-bold"
            : discount
              ? "font-medium text-green-600"
              : "font-medium"
        }
      >
        {value}
      </span>
    </div>
  );
}
