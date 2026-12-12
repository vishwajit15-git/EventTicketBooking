import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getCurrentUser } from '../api/auth.api.js';
import { ApiClientError } from '../api/client.js';
import type { PublicUserDTO } from '../types/api.js';
import { AuthContext } from './auth-context.js';
import { SESSION_TOKEN_KEY } from './auth-storage.js';

function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Best-effort cleanup if storage is restricted
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [user, setUser] = useState<PublicUserDTO | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => readStoredToken() !== null);
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const [hydrationAttempt, setHydrationAttempt] = useState(0);

  const clearSession = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setHydrationError(null);
    setIsLoading(false);
  }, []);

  const login = useCallback((nextToken: string, nextUser: PublicUserDTO) => {
    // Persist explicitly; do not silently pretend the session was saved if storage throws.
    try {
      sessionStorage.setItem(SESSION_TOKEN_KEY, nextToken);
    } catch {
      throw new Error('Unable to persist authentication session in browser storage.');
    }
    setToken(nextToken);
    setUser(nextUser);
    setHydrationError(null);
    setIsLoading(false);
  }, []);

  const retryHydration = useCallback(() => {
    setHydrationAttempt((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!token || user) {
      setIsLoading(false);
      setHydrationError(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setHydrationError(null);

    getCurrentUser(token, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setUser(res.user);
          setHydrationError(null);
          setIsLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof ApiClientError && err.status === 401) {
          clearSession();
          return;
        }
        setHydrationError(
          err instanceof Error ? err.message : 'Unable to verify your session. Please try again.',
        );
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [token, user, hydrationAttempt, clearSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAuthenticated: Boolean(user && token),
        hydrationError,
        retryHydration,
        login,
        logout: clearSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
