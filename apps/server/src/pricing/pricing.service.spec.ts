
import { describe, expect, it } from "vitest";
import {
  calculateSeatRefund,
  DEFAULT_PROMOTIONS,
  price_booking,
} from "./pricing.service";
import type { PricingSeat } from "./pricing.types";

function seat(
  seatId: string,
  sectionCode: string,
  row: string,
  number: number,
  pricePoisha: number,
): PricingSeat {
  return { seatId, sectionCode, row, number, pricePoisha };
}

const tc08Seats = [
  seat("C1", "C", "A", 1, 225000),
  seat("C2", "C", "A", 2, 225000),
  seat("G1", "G", "A", 1, 127500),
  seat("G2", "G", "A", 2, 127500),
  seat("G3", "G", "A", 3, 127500),
];

describe("Pricing acceptance tests", () => {
  it("TC-08: early bird, coupon selection, fee, VAT and payable", () => {
    const result = price_booking(
      tc08Seats,
      DEFAULT_PROMOTIONS,
      "STAGE15",
      new Date("2026-12-31T17:59:59.000Z"),
    );

    expect(result.grossPoisha).toBe(832500);
    expect(result.earlyBirdDiscountPoisha).toBe(99900);
    expect(result.subtotalPoisha).toBe(732600);

    expect(result.groupDiscountPoisha).toBe(58608);
    expect(result.couponDiscountPoisha).toBe(60000);
    expect(result.bookingDiscountPoisha).toBe(60000);
    expect(result.appliedDiscount).toBe("STAGE15");

    expect(result.feePoisha).toBe(15000);
    expect(result.vatPoisha).toBe(34380);
    expect(result.payablePoisha).toBe(722000);

    // TC-12: largest-remainder allocation.
    expect(
      result.seatAllocations.map((item) => [
        item.seatId,
        item.finalPricePoisha,
      ]),
    ).toEqual([
      ["C1", 181783],
      ["C2", 181784],
      ["G1", 103011],
      ["G2", 103011],
      ["G3", 103011],
    ]);

    expect(
      result.seatAllocations.reduce(
        (total, item) => total + item.finalPricePoisha,
        0,
      ),
    ).toBe(672600);
  });

  it("TC-09: early bird ends exactly at midnight Dhaka time", () => {
    const result = price_booking(
      tc08Seats,
      DEFAULT_PROMOTIONS,
      "STAGE15",
      new Date("2026-12-31T18:00:00.000Z"),
    );

    expect(result.grossPoisha).toBe(832500);
    expect(result.earlyBirdDiscountPoisha).toBe(0);
    expect(result.subtotalPoisha).toBe(832500);

    expect(result.groupDiscountPoisha).toBe(66600);
    expect(result.couponDiscountPoisha).toBe(60000);
    expect(result.bookingDiscountPoisha).toBe(66600);
    expect(result.appliedDiscount).toBe("GROUP");

    expect(result.feePoisha).toBe(15000);
    expect(result.vatPoisha).toBe(39045);
    expect(result.payablePoisha).toBe(819900);
  });

  it("TC-10: six VIP seats receive the group discount", () => {
    const vipSeats = Array.from({ length: 6 }, (_, index) =>
      seat(`A-${index + 1}`, "A", "A", index + 1, 350000),
    );

    const result = price_booking(
      vipSeats,
      DEFAULT_PROMOTIONS,
      null,
      new Date("2027-01-01T00:00:00.000Z"),
    );

    expect(result.grossPoisha).toBe(2100000);
    expect(result.earlyBirdDiscountPoisha).toBe(0);
    expect(result.subtotalPoisha).toBe(2100000);

    expect(result.groupDiscountPoisha).toBe(168000);
    expect(result.feePoisha).toBe(15000);
    expect(result.vatPoisha).toBe(97350);
    expect(result.payablePoisha).toBe(2044400);
  });

  it("TC-11: coupon is ineligible when subtotal is below ৳5,000", () => {
    const silverSeats = Array.from({ length: 4 }, (_, index) =>
      seat(`H-${index + 1}`, "H", "A", index + 1, 127500),
    );

    const result = price_booking(
      silverSeats,
      DEFAULT_PROMOTIONS,
      "STAGE15",
      new Date("2026-12-31T17:59:59.000Z"),
    );

    expect(result.grossPoisha).toBe(510000);
    expect(result.earlyBirdDiscountPoisha).toBe(61200);
    expect(result.subtotalPoisha).toBe(448800);

    expect(result.couponDiscountPoisha).toBe(0);
    expect(result.groupDiscountPoisha).toBe(35904);
    expect(result.bookingDiscountPoisha).toBe(35904);
    expect(result.appliedDiscount).toBe("GROUP");

    expect(result.feePoisha).toBe(10322);
    expect(result.vatPoisha).toBe(21161);
    expect(result.payablePoisha).toBe(444400);
  });

  it("TC-13: refund is 90% at exactly 72 hours before the event", () => {
    const eventStartsAt = new Date("2027-01-15T13:00:00.000Z");

    const result = price_booking(
      tc08Seats,
      DEFAULT_PROMOTIONS,
      "STAGE15",
      new Date("2026-12-31T17:59:59.000Z"),
    );

    const c1 = result.seatAllocations.find(
      (item) => item.seatId === "C1",
    )!;

    const g3 = result.seatAllocations.find(
      (item) => item.seatId === "G3",
    )!;

    const at72Hours = new Date("2027-01-12T13:00:00.000Z");

    const c1Refund = calculateSeatRefund(
      c1.finalPricePoisha,
      eventStartsAt,
      at72Hours,
    );

    const g3Refund = calculateSeatRefund(
      g3.finalPricePoisha,
      eventStartsAt,
      at72Hours,
    );

    expect(c1Refund).toEqual({
      refundPercent: 90,
      refundPoisha: 163605,
    });

    expect(g3Refund).toEqual({
      refundPercent: 90,
      refundPoisha: 92710,
    });

    expect(c1Refund.refundPoisha + g3Refund.refundPoisha).toBe(
      256315,
    );
  });

  it("TC-13: refund drops to 50% one second after the 72-hour boundary", () => {
    const eventStartsAt = new Date("2027-01-15T13:00:00.000Z");

    const c1Refund = calculateSeatRefund(
      181783,
      eventStartsAt,
      new Date("2027-01-12T13:00:01.000Z"),
    );

    const g3Refund = calculateSeatRefund(
      103011,
      eventStartsAt,
      new Date("2027-01-12T13:00:01.000Z"),
    );

    expect(c1Refund).toEqual({
      refundPercent: 50,
      refundPoisha: 90892,
    });

    expect(g3Refund).toEqual({
      refundPercent: 50,
      refundPoisha: 51506,
    });

    expect(c1Refund.refundPoisha + g3Refund.refundPoisha).toBe(
      142398,
    );
  });
});
