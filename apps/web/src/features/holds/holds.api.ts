import { api } from "@/lib/axios";

export interface CreateHoldInput {
  eventId: string;
  seatIds: string[];
}

export interface SeatHold {
  id: string;
  seatId: string;
  status: string;
  expiresAt: string;
}

export interface CreateHoldResponse {
  holdId: string;
  eventId: string;
  seatIds: string[];
  expiresAt: string;
  holds: SeatHold[];
  idempotent: boolean;
}

export const holdsApi = {
  create: async (
    input: CreateHoldInput,
    idempotencyKey: string,
  ): Promise<CreateHoldResponse> => {
    const { data } = await api.post<CreateHoldResponse>(
      "/holds",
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
