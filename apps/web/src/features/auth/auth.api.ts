import type {
  LoginInput,
  RegisterInput,
} from "@event-ticketing-platform/validation";

import { api } from "@/lib/axios";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "CUSTOMER" | "ORGANIZER" | "ADMIN";
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

export const authApi = {
  login: async (input: LoginInput): Promise<AuthResponse> => {
    const { data } = await api.post<AuthResponse>(
      "/auth/login",
      input,
    );

    return data;
  },

  register: async (input: RegisterInput): Promise<AuthResponse> => {
    const { data } = await api.post<AuthResponse>(
      "/auth/register",
      input,
    );

    return data;
  },
};