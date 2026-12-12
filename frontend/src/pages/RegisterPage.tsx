import { useState, type SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { register } from '../api/auth.api.js';
import { ApiClientError } from '../api/client.js';
import { Button } from '../components/ui/Button.js';
import { FormField, HERITAGE_INPUT_CLASS } from '../components/ui/FormField.js';
import { Notice } from '../components/ui/Notice.js';

interface RegisterFieldErrors {
  name?: string;
  email?: string;
  password?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateRegisterFields(
  name: string,
  email: string,
  password: string,
): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {};
  const trimmedName = name.trim();
  const trimmedEmail = email.trim();

  if (trimmedName.length === 0) {
    errors.name = 'Name is required.';
  } else if (trimmedName.length > 120) {
    errors.name = 'Name must be at most 120 characters.';
  }

  if (trimmedEmail.length === 0 || !EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address.';
  } else if (trimmedEmail.length > 255) {
    errors.email = 'Email must be at most 255 characters.';
  }

  if (password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  } else if (password.length > 128) {
    errors.password = 'Password must be at most 128 characters.';
  }

  return errors;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const validationErrors = validateRegisterFields(name, email, password);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    setIsSubmitting(true);
    try {
      await register({
        name: name.trim(),
        email: normalizedEmail,
        password,
      });

      const incomingState = (location.state as { from?: unknown } | null) ?? null;
      void navigate('/login', {
        replace: true,
        state: {
          registered: true,
          email: normalizedEmail,
          ...(incomingState?.from ? { from: incomingState.from } : {}),
        },
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'VALIDATION_ERROR' && err.details && err.details.length > 0) {
          const nextFieldErrors: RegisterFieldErrors = {};
          for (const detail of err.details) {
            const key =
              detail.field ?? (detail.path?.[0] !== undefined ? String(detail.path[0]) : '');
            if (key === 'name' || key === 'email' || key === 'password') {
              nextFieldErrors[key] = detail.message;
            }
          }
          if (Object.keys(nextFieldErrors).length > 0) {
            setFieldErrors(nextFieldErrors);
            return;
          }
        }
        setFormError(err.message);
      } else {
        setFormError('Unable to complete registration. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-md border border-heritage-border bg-heritage-surface p-8">
      <p className="font-mono text-xs uppercase tracking-widest text-heritage-muted">Account</p>
      <h1 className="mt-2 font-serif text-3xl tracking-tight text-heritage-ink">Create Account</h1>
      <p className="mt-2 text-sm text-heritage-muted">
        Register to book tickets and manage your reservations.
      </p>

      {formError && (
        <Notice tone="error" className="mt-6">
          {formError}
        </Notice>
      )}

      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
        <FormField id="register-name" label="Full Name" error={fieldErrors.name}>
          <input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? 'register-name-error' : undefined}
            className={HERITAGE_INPUT_CLASS}
          />
        </FormField>

        <FormField id="register-email" label="Email" error={fieldErrors.email}>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
            className={HERITAGE_INPUT_CLASS}
          />
        </FormField>

        <FormField
          id="register-password"
          label="Password"
          hint="8 to 128 characters."
          error={fieldErrors.password}
        >
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'register-password-error' : undefined}
            className={HERITAGE_INPUT_CLASS}
          />
        </FormField>

        <Button type="submit" variant="primary" disabled={isSubmitting} className="w-full">
          {isSubmitting ? 'Creating account...' : 'Create Account'}
        </Button>
      </form>

      <p className="mt-6 border-t border-heritage-border pt-4 text-sm text-heritage-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-heritage-ink underline underline-offset-4">
          Sign In
        </Link>
      </p>
    </section>
  );
}
