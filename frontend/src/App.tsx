import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { AdminRoute } from './auth/AdminRoute.js';
import { AuthProvider } from './auth/AuthContext.js';
import { ProtectedRoute } from './auth/ProtectedRoute.js';
import { AppShell } from './components/layout/AppShell.js';
import { EmptyState } from './components/ui/EmptyState.js';
import { EventDetailPage } from './pages/EventDetailPage.js';
import { EventsListPage } from './pages/EventsListPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { RegisterPage } from './pages/RegisterPage.js';

const MyBookingsPage = lazy(() =>
  import('./pages/MyBookingsPage.js').then((m) => ({ default: m.MyBookingsPage })),
);
const BookingConfirmationPage = lazy(() =>
  import('./pages/BookingConfirmationPage.js').then((m) => ({
    default: m.BookingConfirmationPage,
  })),
);
const AdminEventsPage = lazy(() =>
  import('./pages/AdminEventsPage.js').then((m) => ({ default: m.AdminEventsPage })),
);
const AdminCreateEventPage = lazy(() =>
  import('./pages/AdminCreateEventPage.js').then((m) => ({ default: m.AdminCreateEventPage })),
);
const AdminEditEventPage = lazy(() =>
  import('./pages/AdminEditEventPage.js').then((m) => ({ default: m.AdminEditEventPage })),
);

function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <EmptyState
      title="Page Not Found"
      description="The page you requested does not exist."
      actionLabel="Browse Events"
      onAction={() => {
        void navigate('/events');
      }}
    />
  );
}

export function AppRoutes() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="py-12 text-center font-mono text-xs uppercase tracking-wider text-heritage-muted">
            Loading page...
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<EventsListPage />} />
          <Route path="/events" element={<EventsListPage />} />
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route
            path="/my-bookings"
            element={
              <ProtectedRoute>
                <MyBookingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/bookings/:id/confirmation"
            element={
              <ProtectedRoute>
                <BookingConfirmationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/events"
            element={
              <AdminRoute>
                <AdminEventsPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/events/new"
            element={
              <AdminRoute>
                <AdminCreateEventPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/events/:id/edit"
            element={
              <AdminRoute>
                <AdminEditEventPage />
              </AdminRoute>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
