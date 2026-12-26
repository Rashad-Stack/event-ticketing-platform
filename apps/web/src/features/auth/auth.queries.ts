import { useMutation } from "@tanstack/react-query";

import { authApi } from "./auth.api";

export function useLoginMutation() {
  return useMutation({
    mutationFn: authApi.login,
  });
}

export function useRegisterMutation() {
  return useMutation({
    mutationFn: authApi.register,
  });
}