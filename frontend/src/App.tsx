import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminRoute } from './auth/AdminRoute.js';
import { AuthProvider } from './auth/AuthContext.js';
import { ProtectedRoute } from './auth/ProtectedRoute.js';
import { AppShell } from './components/layout/AppShell.js';
import { AdminCreateEventPage } from './pages/AdminCreateEventPage.js';
import { AdminEditEventPage } from './pages/AdminEditEventPage.js';
import { AdminEventsPage } from './pages/AdminEventsPage.js';
import { BookingConfirmationPage } from './pages/BookingConfirmationPage.js';
import { EventDetailPage } from './pages/EventDetailPage.js';
import { EventsListPage } from './pages/EventsListPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { MyBookingsPage } from './pages/MyBookingsPage.js';
import { RegisterPage } from './pages/RegisterPage.js';

export function AppRoutes() {
  return (
    <AppShell>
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
