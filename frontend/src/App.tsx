import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminRoute } from './auth/AdminRoute.js';
import { AuthProvider } from './auth/AuthContext.js';
import { ProtectedRoute } from './auth/ProtectedRoute.js';
import { AppShell } from './components/layout/AppShell.js';

function PlaceholderPage({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <section className="border border-heritage-border bg-heritage-surface p-8">
      <h1 className="font-serif text-3xl tracking-tight text-heritage-ink">{title}</h1>
      <p className="mt-2 text-sm text-heritage-muted">{subtitle}</p>
    </section>
  );
}

export function AppRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route
          path="/"
          element={
            <PlaceholderPage
              title="Event Ticket Booking System"
              subtitle="Upcoming events discovery will be implemented in Phase 7.3."
            />
          }
        />
        <Route
          path="/events"
          element={
            <PlaceholderPage
              title="Event Ticket Booking System"
              subtitle="Upcoming events discovery will be implemented in Phase 7.3."
            />
          }
        />
        <Route
          path="/events/:id"
          element={
            <PlaceholderPage
              title="Event Details"
              subtitle="Event details and ticket booking will be implemented in Phase 7.3."
            />
          }
        />
        <Route
          path="/login"
          element={
            <PlaceholderPage
              title="Sign In"
              subtitle="Authentication form will be implemented in Phase 7.3."
            />
          }
        />
        <Route
          path="/register"
          element={
            <PlaceholderPage
              title="Register"
              subtitle="Registration form will be implemented in Phase 7.3."
            />
          }
        />
        <Route
          path="/my-bookings"
          element={
            <ProtectedRoute>
              <PlaceholderPage
                title="My Bookings"
                subtitle="Booking history and cancellation will be implemented in Phase 7.4."
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="/bookings/:id/confirmation"
          element={
            <ProtectedRoute>
              <PlaceholderPage
                title="Booking Confirmation"
                subtitle="Booking confirmation details will be implemented in Phase 7.4."
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/events"
          element={
            <AdminRoute>
              <PlaceholderPage
                title="Admin Events"
                subtitle="Admin event management will be implemented in Phase 7.5."
              />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/events/new"
          element={
            <AdminRoute>
              <PlaceholderPage
                title="New Event"
                subtitle="Admin event creation will be implemented in Phase 7.5."
              />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/events/:id/edit"
          element={
            <AdminRoute>
              <PlaceholderPage
                title="Edit Event"
                subtitle="Admin event editing will be implemented in Phase 7.5."
              />
            </AdminRoute>
          }
        />
      </Routes>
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
