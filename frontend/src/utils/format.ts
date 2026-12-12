const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function formatEventDateTime(isoString: string): string {
  const date = new Date(isoString);

  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

export function formatCurrency(amount: number): string {
  if (!Number.isFinite(amount)) {
    throw new RangeError('Currency amount must be finite.');
  }

  if (amount === 0) {
    return 'Free';
  }

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function parseDateParts(dateValue: string): [number, number, number] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
    return null;
  }

  const [year, month, day] = dateValue.split('-').map(Number);

  if (year === undefined || month === undefined || day === undefined) {
    return null;
  }

  const validationDate = new Date(0);
  validationDate.setUTCFullYear(year, month - 1, day);

  if (
    validationDate.getUTCFullYear() !== year ||
    validationDate.getUTCMonth() !== month - 1 ||
    validationDate.getUTCDate() !== day
  ) {
    return null;
  }

  return [year, month, day];
}

function createLocalDateBoundary(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): string {
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(hours, minutes, seconds, milliseconds);

  return date.toISOString();
}

export function toStartOfDayIso(dateValue: string): string | undefined {
  const parsed = parseDateParts(dateValue);

  if (!parsed) {
    return undefined;
  }

  const [year, month, day] = parsed;

  return createLocalDateBoundary(year, month, day, 0, 0, 0, 0);
}

export function toEndOfDayIso(dateValue: string): string | undefined {
  const parsed = parseDateParts(dateValue);

  if (!parsed) {
    return undefined;
  }

  const [year, month, day] = parsed;

  return createLocalDateBoundary(year, month, day, 23, 59, 59, 999);
}

export function toDateTimeLocalValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());

  return `${String(year)}-${month}-${day}T${hours}:${minutes}`;
}

export function fromDateTimeLocalValue(localValue: string): string | null {
  if (!localValue.trim()) {
    return null;
  }
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}
