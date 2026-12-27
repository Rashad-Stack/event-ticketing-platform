import { api } from "@/lib/axios";

export type FakePaymentAction =
  | "SUCCEED"
  | "FAIL"
  | "SUCCEED_DUPLICATE"
  | "SUCCEED_LATE";

export interface FakePaymentResponse {
  action: FakePaymentAction;
  deliveries: number;
  result: {
    status?: string;
    duplicate?: boolean;
    message?: string;
    [key: string]: unknown;
  };
  attempts: Array<{
    status?: string;
    duplicate?: boolean;
    message?: string;
    [key: string]: unknown;
  }>;
}

export const paymentsApi = {
  simulate: async (
    bookingId: string,
    action: FakePaymentAction,
  ): Promise<FakePaymentResponse> => {
    const { data } = await api.post<FakePaymentResponse>("/payments/fake", {
      bookingId,
      action,
    });

    return data;
  },
};
