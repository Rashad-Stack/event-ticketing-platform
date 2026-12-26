
import type {
  BookingPrice,
  PricingPromotions,
  PricingSeat,
  SeatPriceAllocation,
  SeatRefund,
} from "./pricing.types";

export const DEFAULT_PROMOTIONS: PricingPromotions = {
  earlyBirdPercent: 12,
  groupPercent: 8,
  groupMinSeats: 4,
};

const GOLD_SECTIONS = new Set(["C", "D", "E", "F"]);
const SILVER_SECTIONS = new Set(["G", "H", "J", "K", "L", "M"]);

const EARLY_BIRD_CUTOFF = Date.parse("2026-12-31T18:00:00.000Z");
const STAGE15_CUTOFF = Date.parse("2027-01-09T18:00:00.000Z");

const STAGE15_MIN_SUBTOTAL_POISHA = 500_000;
const STAGE15_MAX_DISCOUNT_POISHA = 60_000;

const MIN_FEE_POISHA = 4_000;
const MAX_FEE_POISHA = 15_000;

const FEE_PERCENT = 2.5;
const VAT_PERCENT = 5;

function roundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((numerator + denominator / 2) / denominator);
}

function percentage(amountPoisha: number, percent: number): number {
  return roundHalfUp(amountPoisha * percent, 100);
}

function allocateDiscount(
  seats: PricingSeat[],
  netPrices: number[],
  discountPoisha: number,
  subtotalPoisha: number,
): number[] {
  if (discountPoisha === 0 || subtotalPoisha === 0) {
    return seats.map(() => 0);
  }

  const allocations = seats.map((seat, index) => {
    const numerator = discountPoisha * netPrices[index]!;

    return {
      index,
      amount: Math.floor(numerator / subtotalPoisha),
      remainder: numerator % subtotalPoisha,
      row: seat.row,
      number: seat.number,
    };
  });

  const allocated = allocations.reduce(
    (total, item) => total + item.amount,
    0,
  );

  let remaining = discountPoisha - allocated;

  const remainderOrder = [...allocations].sort(
    (a, b) =>
      b.remainder - a.remainder ||
      a.row.localeCompare(b.row) ||
      a.number - b.number,
  );

  for (let i = 0; i < remaining; i++) {
    const item = remainderOrder[i];

    if (!item) {
      throw new Error("Unable to allocate remaining discount");
    }

    allocations[item.index]!.amount++;
  }

  return allocations.map((item) => item.amount);
}

/**
 * Pure pricing function.
 *
 * All monetary amounts are integer poisha.
 * `at` is the server timestamp when the hold was created.
 */
export function price_booking(
  seats: PricingSeat[],
  promotions: PricingPromotions = DEFAULT_PROMOTIONS,
  coupon: string | null = null,
  at: Date,
): BookingPrice {
  if (seats.length === 0) {
    throw new Error("At least one seat is required");
  }

  if (!Number.isFinite(at.getTime())) {
    throw new Error("Invalid pricing timestamp");
  }

  for (const seat of seats) {
    if (
      !Number.isSafeInteger(seat.pricePoisha) ||
      seat.pricePoisha < 0 ||
      !Number.isInteger(seat.number)
    ) {
      throw new Error(`Invalid price or seat number: ${seat.seatId}`);
    }
  }

  const now = at.getTime();

  const grossPoisha = seats.reduce(
    (total, seat) => total + seat.pricePoisha,
    0,
  );

  // P1: Early bird applies separately to every GOLD/SILVER seat.
  const earlyBirdDiscounts = seats.map((seat) => {
    const eligible =
      GOLD_SECTIONS.has(seat.sectionCode) ||
      SILVER_SECTIONS.has(seat.sectionCode);

    return eligible && now < EARLY_BIRD_CUTOFF
      ? percentage(seat.pricePoisha, promotions.earlyBirdPercent)
      : 0;
  });

  const earlyBirdDiscountPoisha = earlyBirdDiscounts.reduce(
    (total, amount) => total + amount,
    0,
  );

  const netPrices = seats.map(
    (seat, index) => seat.pricePoisha - earlyBirdDiscounts[index]!,
  );

  const subtotalPoisha = netPrices.reduce(
    (total, amount) => total + amount,
    0,
  );

  // P2: Group discount.
  const groupDiscountPoisha =
    seats.length >= promotions.groupMinSeats
      ? percentage(subtotalPoisha, promotions.groupPercent)
      : 0;

  // P3: STAGE15 coupon.
  const couponEligible =
    coupon === "STAGE15" &&
    subtotalPoisha >= STAGE15_MIN_SUBTOTAL_POISHA &&
    now < STAGE15_CUTOFF;

  const couponDiscountPoisha = couponEligible
    ? Math.min(
      percentage(subtotalPoisha, 15),
      STAGE15_MAX_DISCOUNT_POISHA,
    )
    : 0;

  // Only one booking-level discount applies.
  // A tie goes to P2 (group discount).
  const useCoupon = couponDiscountPoisha > groupDiscountPoisha;

  const bookingDiscountPoisha = useCoupon
    ? couponDiscountPoisha
    : groupDiscountPoisha;

  const appliedDiscount: BookingPrice["appliedDiscount"] = useCoupon
    ? "STAGE15"
    : groupDiscountPoisha > 0
      ? "GROUP"
      : null;

  // Allocate the booking discount proportionally.
  const seatDiscounts = allocateDiscount(
    seats,
    netPrices,
    bookingDiscountPoisha,
    subtotalPoisha,
  );

  const seatAllocations: SeatPriceAllocation[] = seats.map(
    (seat, index) => ({
      seatId: seat.seatId,
      basePricePoisha: seat.pricePoisha,
      earlyBirdDiscountPoisha: earlyBirdDiscounts[index]!,
      bookingDiscountPoisha: seatDiscounts[index]!,
      finalPricePoisha:
        netPrices[index]! - seatDiscounts[index]!,
    }),
  );

  const discountedSubtotalPoisha =
    subtotalPoisha - bookingDiscountPoisha;

  // Fee: 2.5%, minimum ৳40, maximum ৳150.
  const feePoisha = Math.min(
    MAX_FEE_POISHA,
    Math.max(
      MIN_FEE_POISHA,
      percentage(discountedSubtotalPoisha, FEE_PERCENT),
    ),
  );

  // VAT: 5% of discounted subtotal plus service fee.
  const vatPoisha = percentage(
    discountedSubtotalPoisha + feePoisha,
    VAT_PERCENT,
  );

  // Payable amount rounds half-up to a whole BDT.
  const beforeWholeTakaRounding =
    discountedSubtotalPoisha + feePoisha + vatPoisha;

  const payablePoisha =
    Math.floor((beforeWholeTakaRounding + 50) / 100) * 100;

  return {
    grossPoisha,
    earlyBirdDiscountPoisha,
    subtotalPoisha,
    groupDiscountPoisha,
    couponDiscountPoisha,
    bookingDiscountPoisha,
    appliedDiscount,
    feePoisha,
    vatPoisha,
    payablePoisha,
    seatAllocations,
  };
}

/**
 * Refund one seat using its final allocated net price.
 * Fee and VAT are intentionally excluded.
 */
export function calculateSeatRefund(
  finalPricePoisha: number,
  eventStartsAt: Date,
  at: Date,
): SeatRefund {
  if (
    !Number.isSafeInteger(finalPricePoisha) ||
    finalPricePoisha < 0 ||
    !Number.isFinite(eventStartsAt.getTime()) ||
    !Number.isFinite(at.getTime())
  ) {
    throw new Error("Invalid refund input");
  }

  const hoursUntilEvent =
    (eventStartsAt.getTime() - at.getTime()) / (60 * 60 * 1000);

  const refundPercent: SeatRefund["refundPercent"] =
    hoursUntilEvent >= 72 ? 90 : hoursUntilEvent >= 24 ? 50 : 0;

  return {
    refundPercent,
    refundPoisha: percentage(finalPricePoisha, refundPercent),
  };
}
