import { createContext } from 'react';
import type { PublicUserDTO } from '../types/api.js';

export interface AuthContextValue {
  user: PublicUserDTO | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  hydrationError: string | null;
  retryHydration: () => void;
  login: (token: string, user: PublicUserDTO) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
