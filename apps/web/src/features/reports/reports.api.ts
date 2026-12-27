import { api } from "@/lib/axios";

export interface OrganizerEvent {
  id: string;
  name: string;
  status: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venue: {
    name: string;
    address: string | null;
  };
}

export interface DailyRevenue {
  date: string;
  revenuePoisha: number;
  bookingCount: number;
  refundedPoisha: number;
}

export interface DailyRevenueResponse {
  eventId: string;
  timezone: string;
  from: string;
  to: string;
  days: DailyRevenue[];
}

export interface SectionOccupancy {
  sectionId: string;
  sectionName: string;
  capacity: number;
  seatsSold: number;
  occupancyPercent: number;
  refundedPoisha: number;
}

export interface SectionOccupancyResponse {
  eventId: string;
  sections: SectionOccupancy[];
}

export type OrganizerBookingStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "CANCELLED"
  | "EXPIRED"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED";

export interface OrganizerBooking {
  id: string;
  status: string;
  customer: {
    email: string;
    name: string;
  };
  seatCount: number;
  subtotalPoisha: number;
  discountPoisha: number;
  feePoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  createdAt: string;
}

export interface OrganizerBookingsResponse {
  eventId: string;
  items: OrganizerBooking[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OrganizerBookingFilters {
  search?: string;
  status?: OrganizerBookingStatus;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export const reportsApi = {
  getEvents: async (): Promise<OrganizerEvent[]> => {
    const { data } = await api.get<OrganizerEvent[]>("/organizer/events");
    return data;
  },

  getDailyRevenue: async (
    eventId: string,
    from: string,
    to: string,
  ): Promise<DailyRevenueResponse> => {
    const { data } = await api.get<DailyRevenueResponse>(
      `/organizer/reports/${eventId}/daily-revenue`,
      { params: { from, to } },
    );
    return data;
  },

  getSectionOccupancy: async (
    eventId: string,
  ): Promise<SectionOccupancyResponse> => {
    const { data } = await api.get<SectionOccupancyResponse>(
      `/organizer/reports/${eventId}/section-occupancy`,
    );
    return data;
  },

  getBookings: async (
    eventId: string,
    filters: OrganizerBookingFilters = {},
  ): Promise<OrganizerBookingsResponse> => {
    const { data } = await api.get<OrganizerBookingsResponse>(
      `/organizer/reports/${eventId}/bookings`,
      { params: filters },
    );
    return data;
  },
};
