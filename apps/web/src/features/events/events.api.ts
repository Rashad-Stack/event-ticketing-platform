import { api } from "@/lib/axios";

export interface EventSection {
  id: string;
  name: string;
  code: string;
  seats: {
    id: string;
    row: string;
    number: number;
    label: string;
  }[];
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