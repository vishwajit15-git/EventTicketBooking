import type {
  CurrentUserResponse,
  LoginRequest,
  LoginResponse,
  RegisterRequest,
  RegisterResponse,
} from '../types/api.js';
import { apiRequest } from './client.js';

export function register(input: RegisterRequest): Promise<RegisterResponse> {
  return apiRequest<RegisterResponse>('/auth/register', {
    method: 'POST',
    body: input,
  });
}

export function login(input: LoginRequest): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: input,
  });
}

export function getCurrentUser(
  token: string,
  options?: { signal?: AbortSignal; onUnauthorized?: () => void },
): Promise<CurrentUserResponse> {
  return apiRequest<CurrentUserResponse>('/auth/me', {
    token,
    signal: options?.signal,
    onUnauthorized: options?.onUnauthorized,
  });
}
