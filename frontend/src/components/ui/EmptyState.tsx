import { Button } from './Button.js';

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="rounded-[2px] border border-heritage-border bg-heritage-surface p-8 text-center">
      <h2 className="font-serif text-2xl text-heritage-ink">{title}</h2>
      {description && <p className="mt-2 text-sm text-heritage-muted">{description}</p>}
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button variant="secondary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
