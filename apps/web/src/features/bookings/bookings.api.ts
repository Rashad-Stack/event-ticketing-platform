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
};
