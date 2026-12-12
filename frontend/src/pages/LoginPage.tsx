import { useState, type SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { login as loginRequest } from '../api/auth.api.js';
import { ApiClientError } from '../api/client.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from '../components/ui/Button.js';
import { FormField, HERITAGE_INPUT_CLASS } from '../components/ui/FormField.js';
import { Notice } from '../components/ui/Notice.js';

interface LoginFieldErrors {
  email?: string;
  password?: string;
}

interface LoginLocationState {
  registered?: boolean;
  email?: string;
  from?:
    | string
    | {
        pathname?: string;
        search?: string;
        hash?: string;
      };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateLoginFields(email: string, password: string): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const trimmedEmail = email.trim();

  if (trimmedEmail.length === 0 || !EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address.';
  } else if (trimmedEmail.length > 255) {
    errors.email = 'Email must be at most 255 characters.';
  }

  if (password.length === 0) {
    errors.password = 'Password is required.';
  } else if (password.length > 128) {
    errors.password = 'Password must be at most 128 characters.';
  }

  return errors;
}

function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code <= 31 || code === 127) {
      return true;
    }
  }

  return false;
}

function resolveDestination(from: unknown): string {
  let target = '/events';

  if (typeof from === 'string') {
    target = from;
  } else if (
    from !== null &&
    typeof from === 'object' &&
    'pathname' in from &&
    typeof from.pathname === 'string'
  ) {
    const search = 'search' in from && typeof from.search === 'string' ? from.search : '';

    const hash = 'hash' in from && typeof from.hash === 'string' ? from.hash : '';

    target = `${from.pathname}${search}${hash}`;
  }

  // Only accept a single-leading-slash internal path.
  if (
    !target.startsWith('/') ||
    target.startsWith('//') ||
    target.includes('\\') ||
    containsControlCharacters(target)
  ) {
    return '/events';
  }

  try {
    const url = new URL(target, 'https://event-booking.internal');

    if (url.origin !== 'https://event-booking.internal') {
      return '/events';
    }

    const pathname = url.pathname.replace(/\/+$/, '').toLowerCase();

    // Avoid redirecting back to authentication pages.
    if (pathname === '/login' || pathname === '/register') {
      return '/events';
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/events';
  }
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const locationState = (location.state as LoginLocationState | null) ?? null;

  const [email, setEmail] = useState(locationState?.email ?? '');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const validationErrors = validateLoginFields(email, password);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await loginRequest({
        email: email.trim().toLowerCase(),
        password,
      });
      login(response.token, response.user);
      void navigate(resolveDestination(locationState?.from), { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else if (err instanceof Error) {
        setFormError(err.message);
      } else {
        setFormError('Unable to sign in. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-md border border-heritage-border bg-heritage-surface p-8">
      <p className="font-mono text-xs uppercase tracking-widest text-heritage-muted">Account</p>
      <h1 className="mt-2 font-serif text-3xl tracking-tight text-heritage-ink">Sign In</h1>
      <p className="mt-2 text-sm text-heritage-muted">
        Sign in with your email and password to manage your bookings.
      </p>

      {locationState?.registered && !formError && (
        <Notice tone="success" className="mt-6">
          Account created. Please sign in to continue.
        </Notice>
      )}

      {formError && (
        <Notice tone="error" className="mt-6">
          {formError}
        </Notice>
      )}

      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
        <FormField id="login-email" label="Email" error={fieldErrors.email}>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
            className={HERITAGE_INPUT_CLASS}
          />
        </FormField>

        <FormField id="login-password" label="Password" error={fieldErrors.password}>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
            className={HERITAGE_INPUT_CLASS}
          />
        </FormField>

        <Button type="submit" variant="primary" disabled={isSubmitting} className="w-full">
          {isSubmitting ? 'Signing in...' : 'Sign In'}
        </Button>
      </form>

      <p className="mt-6 border-t border-heritage-border pt-4 text-sm text-heritage-muted">
        Need an account?{' '}
        <Link
          to="/register"
          state={locationState?.from ? { from: locationState.from } : undefined}
          className="font-medium text-heritage-ink underline underline-offset-4"
        >
          Register
        </Link>
      </p>
    </section>
  );
}
