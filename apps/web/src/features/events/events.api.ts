
import { api } from "@/lib/axios";

export type SeatAvailability = "AVAILABLE" | "HELD" | "SOLD";

export interface EventSeat {
  id: string;
  row: string;
  number: number;
  label: string;
  availability?: SeatAvailability;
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

export const eventsApi = {
  getAll: async (): Promise<Event[]> => {
    const { data } = await api.get<Event[]>("/events");
    return data;
  },

  getById: async (eventId: string): Promise<Event> => {
    const { data } = await api.get<Event>(`/events/${eventId}`);
    return data;
  },
};
