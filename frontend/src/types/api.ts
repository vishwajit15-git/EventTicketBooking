export type UserRole = 'USER' | 'ADMIN';

export interface PublicUserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
}

export interface RegisterResponse {
  user: PublicUserDTO;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  user: PublicUserDTO;
}

export interface CurrentUserResponse {
  user: PublicUserDTO;
}

export interface EventDTO {
  id: string;
  eventCode: string;
  name: string;
  description: string | null;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  totalCapacity: number;
  availableSeats: number;
  createdAt: string;
  updatedAt: string;
}

export interface EventListFilters {
  name?: string;
  venue?: string;
  category?: string;
  startDate?: string;
  endDate?: string;
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  limit?: number;
}

export interface CreateEventRequest {
  eventCode: string;
  name: string;
  description?: string | null;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  availableSeats: number;
}

export interface UpdateEventRequest {
  eventCode: string;
  name: string;
  description: string | null;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
}

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface BookingEventSummaryDTO {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
}

export interface BookingDTO {
  id: string;
  userId: string;
  eventId: string;
  quantity: number;
  ticketPriceAtBooking: number;
  totalPrice: number;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
  updatedAt: string;
  canCancel: boolean;
  event: BookingEventSummaryDTO;
}

export interface CreateBookingRequest {
  eventId: string;
  quantity: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface SingleResponse<T> {
  data: T;
}

export interface ApiErrorDetail {
  field?: string;
  path?: Array<string | number>;
  message: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
}
