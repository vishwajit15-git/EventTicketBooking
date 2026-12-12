import type {
  BookingDTO,
  CreateBookingRequest,
  PaginatedResponse,
  SingleResponse,
} from '../types/api.js';
import { apiRequest } from './client.js';

export function createBooking(
  token: string,
  input: CreateBookingRequest,
  onUnauthorized?: () => void,
): Promise<SingleResponse<BookingDTO>> {
  return apiRequest<SingleResponse<BookingDTO>>('/bookings', {
    method: 'POST',
    body: input,
    token,
    onUnauthorized,
  });
}

export function listMyBookings(
  token: string,
  params?: { page?: number; limit?: number },
  onUnauthorized?: () => void,
  signal?: AbortSignal,
): Promise<PaginatedResponse<BookingDTO>> {
  const qs = new URLSearchParams();
  if (params?.page !== undefined) {
    qs.set('page', String(params.page));
  }
  if (params?.limit !== undefined) {
    qs.set('limit', String(params.limit));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PaginatedResponse<BookingDTO>>(`/bookings${suffix}`, {
    token,
    onUnauthorized,
    signal,
  });
}

export function getBookingById(
  token: string,
  id: string,
  onUnauthorized?: () => void,
  signal?: AbortSignal,
): Promise<SingleResponse<BookingDTO>> {
  return apiRequest<SingleResponse<BookingDTO>>(`/bookings/${encodeURIComponent(id)}`, {
    token,
    onUnauthorized,
    signal,
  });
}

export function cancelBooking(
  token: string,
  id: string,
  onUnauthorized?: () => void,
): Promise<SingleResponse<BookingDTO>> {
  return apiRequest<SingleResponse<BookingDTO>>(`/bookings/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    token,
    onUnauthorized,
  });
}
