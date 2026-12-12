import type {
  CreateEventRequest,
  EventDTO,
  EventListFilters,
  PaginatedResponse,
  SingleResponse,
  UpdateEventRequest,
} from '../types/api.js';
import { apiRequest } from './client.js';

function buildQueryString(filters?: EventListFilters): string {
  if (!filters) {
    return '';
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function listPublicEvents(
  filters?: EventListFilters,
  signal?: AbortSignal,
): Promise<PaginatedResponse<EventDTO>> {
  return apiRequest<PaginatedResponse<EventDTO>>(`/events${buildQueryString(filters)}`, { signal });
}

export function getPublicEvent(
  id: string,
  signal?: AbortSignal,
): Promise<SingleResponse<EventDTO>> {
  return apiRequest<SingleResponse<EventDTO>>(`/events/${encodeURIComponent(id)}`, { signal });
}

export function listAdminEvents(
  token: string,
  filters?: EventListFilters,
  onUnauthorized?: () => void,
  signal?: AbortSignal,
): Promise<PaginatedResponse<EventDTO>> {
  return apiRequest<PaginatedResponse<EventDTO>>(`/admin/events${buildQueryString(filters)}`, {
    token,
    onUnauthorized,
    signal,
  });
}

export function createAdminEvent(
  token: string,
  input: CreateEventRequest,
  onUnauthorized?: () => void,
): Promise<SingleResponse<EventDTO>> {
  return apiRequest<SingleResponse<EventDTO>>('/admin/events', {
    method: 'POST',
    body: input,
    token,
    onUnauthorized,
  });
}

export function updateAdminEvent(
  token: string,
  id: string,
  input: UpdateEventRequest,
  onUnauthorized?: () => void,
): Promise<SingleResponse<EventDTO>> {
  return apiRequest<SingleResponse<EventDTO>>(`/admin/events/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: input,
    token,
    onUnauthorized,
  });
}

export function addAdminEventSeats(
  token: string,
  id: string,
  seatsToAdd: number,
  onUnauthorized?: () => void,
): Promise<SingleResponse<EventDTO>> {
  return apiRequest<SingleResponse<EventDTO>>(`/admin/events/${encodeURIComponent(id)}/seats`, {
    method: 'POST',
    body: { seatsToAdd },
    token,
    onUnauthorized,
  });
}

export async function deleteAdminEvent(
  token: string,
  id: string,
  onUnauthorized?: () => void,
): Promise<void> {
  await apiRequest(`/admin/events/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token,
    onUnauthorized,
  });
}
