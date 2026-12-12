import type { ReactNode } from 'react';

export const HERITAGE_INPUT_CLASS =
  'w-full rounded-[2px] border border-heritage-border bg-heritage-surface px-3 py-2 text-sm text-heritage-ink placeholder:text-heritage-muted focus:border-heritage-ink focus:outline-none';

export interface FormFieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

export function FormField({ id, label, error, hint, children }: FormFieldProps) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className="block font-mono text-xs uppercase tracking-wider text-heritage-ink"
      >
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-heritage-muted">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-xs text-heritage-error">
          {error}
        </p>
      )}
    </div>
  );
}
