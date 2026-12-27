import { api } from "@/lib/axios";

export interface CreateBookingInput {
  holdId: string;
  coupon?: string;
}

export interface BookingSeatPrice {
  seatId: string;
  basePricePoisha: number;
  discountPoisha: number;
  finalPricePoisha: number;
}

export interface CreateBookingResponse {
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
  expiresAt: string;
  idempotent: boolean;
  seats: BookingSeatPrice[];
}

export interface CustomerBooking {
  id: string;
  eventId: string;
  status: string;
  subtotalPoisha: number;
  discountPoisha: number;
  feePoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  currency: string;
  expiresAt: string;
  createdAt: string;
  event: {
    name: string;
    startsAt: string;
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
}

export interface CustomerBookingsResponse {
  items: CustomerBooking[];
  nextCursor: string | null;
  hasMore: boolean;
}

export const bookingsApi = {
  create: async (
    input: CreateBookingInput,
    idempotencyKey: string,
  ): Promise<CreateBookingResponse> => {
    const { data } = await api.post<CreateBookingResponse>(
      "/bookings",
      input,
      {
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
      },
    );

    return data;
  },

  list: async (
    params: { cursor?: string; limit?: number } = {},
  ): Promise<CustomerBookingsResponse> => {
    const { data } = await api.get<CustomerBookingsResponse>(
      "/bookings",
      { params },
    );

    return data;
  },
};
