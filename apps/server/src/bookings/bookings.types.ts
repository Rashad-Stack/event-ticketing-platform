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

export type BookingDetailResult = {
  id: string;
  eventId: string;
  userId: string;
  status: string;
  subtotalPoisha: number;
  discountPoisha: number;
  feePoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  currency: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  seats: {
    id: string;
    bookingId: string;
    eventId: string;
    seatId: string;
    status: string;
    basePricePoisha: number;
    discountPoisha: number;
    finalPricePoisha: number;
  }[];
  payments: {
    status: string;
    amountPoisha: number;
    currency: string;
    providerRef: string | null;
  }[];
  event: {
    id: string;
    name: string;
    startsAt: Date;
    timezone: string;
  };
};

export type CustomerBookingsResult = {
  items: {
    id: string;
    eventId: string;
    status: string;
    subtotalPoisha: number;
    discountPoisha: number;
    feePoisha: number;
    vatPoisha: number;
    totalPoisha: number;
    currency: string;
    expiresAt: Date;
    createdAt: Date;
    event: {
      name: string;
      startsAt: Date;
      timezone: string;
    };
    payments: {
      status: string;
      amountPoisha: number;
      currency: string;
    }[];
    seats: {
      id: string;
      seatId: string;
      status: string;
      finalPricePoisha: number;
      seat: {
        label: string;
        row: string;
        number: number;
        section: {
          name: string;
        };
      };
    }[];
  }[];
  nextCursor: string | null;
  hasMore: boolean;
};