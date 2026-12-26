import axios from "axios";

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

// Normalize API errors.
api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      const message =
        error.response?.data?.message ??
        error.message ??
        "Something went wrong";

      return Promise.reject(new Error(
        Array.isArray(message) ? message.join(", ") : String(message),
      ));
    }

    return Promise.reject(error);
  },
);