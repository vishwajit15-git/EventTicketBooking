import type { ReactNode } from 'react';

export type NoticeTone = 'error' | 'success' | 'info';

export interface NoticeProps {
  tone?: NoticeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<NoticeTone, string> = {
  error: 'border-heritage-error text-heritage-error',
  success: 'border-heritage-accent text-heritage-accent',
  info: 'border-heritage-border text-heritage-ink',
};

export function Notice({ tone = 'info', children, className = '' }: NoticeProps) {
  const role = tone === 'error' ? 'alert' : 'status';
  return (
    <div
      role={role}
      className={`rounded-[2px] border bg-heritage-surface px-4 py-3 text-sm ${TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {children}
    </div>
  );
}
