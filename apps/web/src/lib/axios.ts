
import axios from "axios";

import { clearAuthSession } from "@/lib/auth-session";

const API_URL =
  import.meta.env.VITE_SERVER_URL || "http://localhost:3000";

const TOKEN_KEY = "ticketing_access_token";

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

// Attach JWT automatically when available.
api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem(TOKEN_KEY);

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// Handle expired sessions and preserve useful API errors.

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 401) {
        const token = sessionStorage.getItem(TOKEN_KEY);

        if (token) {
          clearAuthSession();
          window.location.assign("/login");
        }
      }

      const responseMessage = error.response?.data?.message;

      error.message =
        (Array.isArray(responseMessage)
          ? responseMessage.join(", ")
          : typeof responseMessage === "string"
            ? responseMessage
            : null) ??
        error.message ??
        "Something went wrong";

      // Preserve AxiosError and its response data/status.
      return Promise.reject(error);
    }

    return Promise.reject(error);
  },
);

