import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AppShell } from '../src/components/layout/AppShell.js';
import { Button } from '../src/components/ui/Button.js';
import { EmptyState } from '../src/components/ui/EmptyState.js';
import { Notice } from '../src/components/ui/Notice.js';
import { Pagination } from '../src/components/ui/Pagination.js';

describe('UI primitives & AppShell', () => {
  it('renders Button variants and respects disabled state', () => {
    const onClick = vi.fn();
    render(
      <>
        <Button variant="primary" onClick={onClick}>
          Primary
        </Button>
        <Button variant="secondary" disabled onClick={onClick}>
          Disabled
        </Button>
        <Button variant="danger">Danger</Button>
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Primary' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disabled' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Disabled' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Danger' })).toBeInTheDocument();
  });

  it('renders Notice with semantic roles for error, success, and info', () => {
    render(
      <>
        <Notice tone="error">Something failed</Notice>
        <Notice tone="success">Saved</Notice>
        <Notice tone="info">Note</Notice>
      </>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Something failed');
    expect(screen.getAllByRole('status')).toHaveLength(2);
  });

  it('renders EmptyState with optional action callback', () => {
    const onAction = vi.fn();
    render(
      <EmptyState
        title="No events found"
        description="Try adjusting your filters."
        actionLabel="Clear Filters"
        onAction={onAction}
      />,
    );

    expect(screen.getByText('No events found')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('renders Pagination controls and invokes onPageChange', () => {
    const onPageChange = vi.fn();
    render(<Pagination page={2} totalPages={3} total={45} onPageChange={onPageChange} />);

    expect(screen.getByText(/page 2 of 3/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /previous/i }));
    fireEvent.click(screen.getByRole('button', { name: /next/i }));

    expect(onPageChange).toHaveBeenNthCalledWith(1, 1);
    expect(onPageChange).toHaveBeenNthCalledWith(2, 3);
  });

  it('renders guest navigation in AppShell', () => {
    sessionStorage.clear();
    render(
      <MemoryRouter>
        <AuthProvider>
          <AppShell>
            <div>Body</div>
          </AppShell>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /events/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /register/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /my bookings/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /admin/i })).not.toBeInTheDocument();
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  });
});
