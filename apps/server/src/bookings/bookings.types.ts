export type CreateBookingResult = {
  bookingId: string;
  paymentId: string;
  providerRef: string;
  status: string;
  paymentStatus: string;
  subtotalPoisha: number;
  discountPoisha: number;
  feePoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  currency: string;
  expiresAt: Date;
  idempotent: boolean;
  seats: {
    seatId: string;
    basePricePoisha: number;
    discountPoisha: number;
    finalPricePoisha: number;
  }[];
};