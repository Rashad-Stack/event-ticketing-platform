import type { AuthUser } from "@/features/auth/auth.api";

const TOKEN_KEY = "ticketing_access_token";
const USER_KEY = "ticketing_user";

export function saveAuthSession(user: AuthUser, token: string) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}