import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../api/client.js';
import type { CreateEventRequest, UpdateEventRequest } from '../../types/api.js';
import { fromDateTimeLocalValue } from '../../utils/format.js';
import { Button } from '../ui/Button.js';
import { FormField, HERITAGE_INPUT_CLASS } from '../ui/FormField.js';
import { Notice } from '../ui/Notice.js';

export interface AdminEventFormValues {
  eventCode: string;
  name: string;
  description: string;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: string;
  availableSeats: string;
}

type FieldErrors = Partial<Record<keyof AdminEventFormValues, string>>;

interface AdminEventFormBaseProps {
  initialValues?: AdminEventFormValues;
  disabledReason?: string | null;
  onUnauthorized?: () => void;
}

interface CreateModeProps extends AdminEventFormBaseProps {
  mode: 'create';
  onSubmit: (payload: CreateEventRequest) => Promise<void>;
}

interface EditModeProps extends AdminEventFormBaseProps {
  mode: 'edit';
  onSubmit: (payload: UpdateEventRequest) => Promise<void>;
}

export type AdminEventFormProps = CreateModeProps | EditModeProps;

const DEFAULT_VALUES: AdminEventFormValues = {
  eventCode: '',
  name: '',
  description: '',
  venue: '',
  category: '',
  dateTime: '',
  ticketPrice: '',
  availableSeats: '',
};

function validateFormValues(
  values: AdminEventFormValues,
  mode: 'create' | 'edit',
): { errors: FieldErrors; isoDateTime?: string; ticketPrice?: number; availableSeats?: number } {
  const errors: FieldErrors = {};

  const code = values.eventCode.trim();
  if (code.length === 0) {
    errors.eventCode = 'Event code is required.';
  } else if (code.length > 50) {
    errors.eventCode = 'Event code must be at most 50 characters.';
  }

  const name = values.name.trim();
  if (name.length === 0) {
    errors.name = 'Event name is required.';
  } else if (name.length > 200) {
    errors.name = 'Event name must be at most 200 characters.';
  }

  const venue = values.venue.trim();
  if (venue.length === 0) {
    errors.venue = 'Venue is required.';
  } else if (venue.length > 200) {
    errors.venue = 'Venue must be at most 200 characters.';
  }

  const category = values.category.trim();
  if (category.length === 0) {
    errors.category = 'Category is required.';
  } else if (category.length > 100) {
    errors.category = 'Category must be at most 100 characters.';
  }

  const isoDateTime = fromDateTimeLocalValue(values.dateTime);
  if (!isoDateTime) {
    errors.dateTime = 'Valid event date and time is required.';
  } else if (new Date(isoDateTime).getTime() <= Date.now()) {
    errors.dateTime = 'Event date and time must be in the future.';
  }

  const priceRaw = values.ticketPrice.trim();
  const parsedPrice = Number(priceRaw);
  if (priceRaw === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
    errors.ticketPrice = 'Ticket price must be 0 or greater.';
  } else if (Number(parsedPrice.toFixed(2)) !== parsedPrice) {
    errors.ticketPrice = 'Ticket price must have at most 2 decimal places.';
  }

  let parsedSeats: number | undefined;
  if (mode === 'create') {
    const seatsRaw = values.availableSeats.trim();
    if (!/^\d+$/.test(seatsRaw)) {
      errors.availableSeats = 'Available seats must be a whole number 0 or greater.';
    } else {
      parsedSeats = Number(seatsRaw);
      if (!Number.isSafeInteger(parsedSeats) || parsedSeats < 0) {
        errors.availableSeats = 'Available seats must be 0 or greater.';
      }
    }
  }

  return {
    errors,
    isoDateTime: isoDateTime ?? undefined,
    ticketPrice: parsedPrice,
    availableSeats: parsedSeats,
  };
}

function mapBackendFieldErrors(err: ApiClientError): FieldErrors {
  const mapped: FieldErrors = {};
  if (!err.details) {
    return mapped;
  }

  for (const detail of err.details) {
    const key = detail.field ?? (detail.path?.[0] !== undefined ? String(detail.path[0]) : '');
    if (
      key === 'eventCode' ||
      key === 'name' ||
      key === 'description' ||
      key === 'venue' ||
      key === 'category' ||
      key === 'dateTime' ||
      key === 'ticketPrice' ||
      key === 'availableSeats'
    ) {
      mapped[key] = detail.message;
    }
  }

  return mapped;
}

export function AdminEventForm(props: AdminEventFormProps) {
  const { mode, initialValues = DEFAULT_VALUES, disabledReason = null } = props;
  const [values, setValues] = useState<AdminEventFormValues>(initialValues);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isDisabled = Boolean(disabledReason) || isSubmitting;

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isDisabled) {
      return;
    }

    setFormError(null);
    const validation = validateFormValues(values, mode);
    setFieldErrors(validation.errors);
    if (
      Object.keys(validation.errors).length > 0 ||
      !validation.isoDateTime ||
      validation.ticketPrice === undefined
    ) {
      return;
    }

    const trimmedDescription = values.description.trim();
    const basePayload: UpdateEventRequest = {
      eventCode: values.eventCode.trim().toUpperCase(),
      name: values.name.trim(),
      description: trimmedDescription.length > 0 ? trimmedDescription : null,
      venue: values.venue.trim(),
      category: values.category.trim(),
      dateTime: validation.isoDateTime,
      ticketPrice: validation.ticketPrice,
    };

    setIsSubmitting(true);
    try {
      if (mode === 'create') {
        await props.onSubmit({
          ...basePayload,
          availableSeats: validation.availableSeats ?? 0,
        });
      } else {
        await props.onSubmit(basePayload);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }

      if (err instanceof ApiClientError) {
        if (err.code === 'VALIDATION_ERROR') {
          const mapped = mapBackendFieldErrors(err);
          if (Object.keys(mapped).length > 0) {
            setFieldErrors(mapped);
            return;
          }
        }
        setFormError(err.message);
      } else {
        setFormError('Unable to save event. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {disabledReason && <Notice tone="error">{disabledReason}</Notice>}
      {formError && <Notice tone="error">{formError}</Notice>}

      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <FormField
            id="event-code"
            label="Event Code"
            hint="Trimmed and stored in uppercase."
            error={fieldErrors.eventCode}
          >
            <input
              id="event-code"
              type="text"
              value={values.eventCode}
              disabled={isDisabled}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, eventCode: e.target.value }));
              }}
              className={HERITAGE_INPUT_CLASS}
            />
          </FormField>

          <FormField id="event-name" label="Event Name" error={fieldErrors.name}>
            <input
              id="event-name"
              type="text"
              value={values.name}
              disabled={isDisabled}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, name: e.target.value }));
              }}
              className={HERITAGE_INPUT_CLASS}
            />
          </FormField>
        </div>

        <FormField
          id="event-description"
          label="Description"
          hint="Optional."
          error={fieldErrors.description}
        >
          <textarea
            id="event-description"
            rows={4}
            value={values.description}
            disabled={isDisabled}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, description: e.target.value }));
            }}
            className={HERITAGE_INPUT_CLASS}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <FormField id="event-venue" label="Venue" error={fieldErrors.venue}>
            <input
              id="event-venue"
              type="text"
              value={values.venue}
              disabled={isDisabled}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, venue: e.target.value }));
              }}
              className={HERITAGE_INPUT_CLASS}
            />
          </FormField>

          <FormField id="event-category" label="Category" error={fieldErrors.category}>
            <input
              id="event-category"
              type="text"
              value={values.category}
              disabled={isDisabled}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, category: e.target.value }));
              }}
              className={HERITAGE_INPUT_CLASS}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <FormField id="event-datetime" label="Date & Time" error={fieldErrors.dateTime}>
            <input
              id="event-datetime"
              type="datetime-local"
              value={values.dateTime}
              disabled={isDisabled}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, dateTime: e.target.value }));
              }}
              className={HERITAGE_INPUT_CLASS}
            />
          </FormField>

          <FormField id="event-price" label="Ticket Price (INR)" error={fieldErrors.ticketPrice}>
            <input
              id="event-price"
              type="number"
              min="0"
              step="0.01"
              value={values.ticketPrice}
              disabled={isDisabled}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, ticketPrice: e.target.value }));
              }}
              className={HERITAGE_INPUT_CLASS}
            />
          </FormField>

          {mode === 'create' && (
            <FormField id="event-seats" label="Available Seats" error={fieldErrors.availableSeats}>
              <input
                id="event-seats"
                type="number"
                min="0"
                step="1"
                value={values.availableSeats}
                disabled={isDisabled}
                onChange={(e) => {
                  setValues((prev) => ({ ...prev, availableSeats: e.target.value }));
                }}
                className={HERITAGE_INPUT_CLASS}
              />
            </FormField>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-heritage-border pt-5">
          <Link
            to="/admin/events"
            className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-4 py-2 text-sm font-medium text-heritage-ink transition-colors duration-150 hover:border-heritage-ink"
          >
            Cancel
          </Link>
          <Button type="submit" variant="primary" disabled={isDisabled}>
            {mode === 'create'
              ? isSubmitting
                ? 'Creating...'
                : 'Create Event'
              : isSubmitting
                ? 'Saving...'
                : 'Save Changes'}
          </Button>
        </div>
      </form>
    </div>
  );
}
