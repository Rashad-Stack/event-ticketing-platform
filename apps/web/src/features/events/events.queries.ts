import { useQuery } from "@tanstack/react-query";

import { eventsApi } from "./events.api";

export const eventKeys = {
  all: ["events"] as const,
  detail: (eventId: string) => ["events", eventId] as const,
};

export function useEventsQuery() {
  return useQuery({
    queryKey: eventKeys.all,
    queryFn: eventsApi.getAll,
  });
}

export function useEventQuery(eventId: string) {
  return useQuery({
    queryKey: eventKeys.detail(eventId),
    queryFn: () => eventsApi.getById(eventId),
    enabled: Boolean(eventId),
  });
}