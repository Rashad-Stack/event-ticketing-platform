
export type PricingSeat = {
  seatId: string;
  sectionCode: string;
  row: string;
  number: number;
  pricePoisha: number;
};

export type PricingPromotions = {
  earlyBirdPercent: number;
  groupPercent: number;
  groupMinSeats: number;
};

export type SeatPriceAllocation = {
  seatId: string;
  basePricePoisha: number;
  earlyBirdDiscountPoisha: number;
  bookingDiscountPoisha: number;
  finalPricePoisha: number;
};

export type BookingPrice = {
  grossPoisha: number;
  earlyBirdDiscountPoisha: number;
  subtotalPoisha: number;
  groupDiscountPoisha: number;
  couponDiscountPoisha: number;
  bookingDiscountPoisha: number;
  appliedDiscount: "GROUP" | "STAGE15" | null;
  feePoisha: number;
  vatPoisha: number;
  payablePoisha: number;
  seatAllocations: SeatPriceAllocation[];
};

export type SeatRefund = {
  refundPercent: 90 | 50 | 0;
  refundPoisha: number;
};
