import type {
  LoginInput,
  RegisterInput,
} from "@event-ticketing-platform/validation";

const API_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:3000";

const TOKEN_KEY = "ticketing_access_token";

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

export interface EventSeat {
  id: string;
  row: string;
  number: number;
  label: string;
}

export interface EventSection {
  id: string;
  name: string;
  code: string;
  seats: EventSeat[];
}

export interface EventSectionPrice {
  pricePoisha: number;
  section: EventSection;
}

export interface Event {
  id: string;
  name: string;
  description: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venue: {
    name: string;
    address: string;
  };
  sectionPrices: EventSectionPrice[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getAccessToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearAccessToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const token = getAccessToken();

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      typeof data === "object" &&
      data !== null &&
      "message" in data
        ? Array.isArray(data.message)
          ? data.message.join(", ")
          : String(data.message)
        : `Request failed (${response.status})`;

    throw new ApiError(message, response.status);
  }

  return data as T;
}

export const authApi = {
  register: (input: RegisterInput) =>
    apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  login: (input: LoginInput) =>
    apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};

export const eventsApi = {
  getAll: () => apiRequest<Event[]>("/events"),

  getById: (eventId: string) =>
    apiRequest<Event>(`/events/${eventId}`),
};