import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Suspense, lazy, useEffect, useState } from 'react';
import { NotificationProvider } from './context/NotificationContext';
import { ThemeProvider } from './context/ThemeContext';
import { getCurrentUser, isSessionValid } from './utils/auth';

const Login = lazy(() => import('./pages/Login/Login'));
const DashboardLayout = lazy(() => import('./components/layout/DashboardLayout'));
const DtrPage = lazy(() => import('./pages/DTR/DtrPage'));
const FixedDtrPage = lazy(() => import('./pages/DTR/FixedDtrPage'));
const AdminDtrPage = lazy(() => import('./pages/DTR/AdminDtrPage'));
const CalendarPage = lazy(() => import('./pages/Calendar/CalendarPage'));
const EmployeeManagement = lazy(() => import('./pages/Employees/EmployeeManagement'));
const ProfilePage = lazy(() => import('./pages/Profile/ProfilePage'));
const ApprovalRequestsPage = lazy(() => import('./pages/Calendar/ApprovalRequestsPage'));
const MyRequestsPage = lazy(() => import('./pages/Calendar/MyRequestsPage'));
const ScheduleTrackerPage = lazy(() => import('./pages/Calendar/ScheduleTrackerPage'));
const SystemLogsPage = lazy(() => import('./pages/SystemLogs/SystemLogsPage'));
const LeaveTracker = lazy(() => import('./pages/Leaves/LeaveTracker'));
const LeaveManagement = lazy(() => import('./pages/Leaves/LeaveManagement'));
const ChatPage = lazy(() => import('./pages/Chat/ChatPage'));
const RecycleBinPage = lazy(() => import('./pages/Calendar/RecycleBinPage'));
const SentEmailsPage = lazy(() => import('./pages/SentEmails/SentEmailsPage'));
const AnnouncementsPage = lazy(() => import('./pages/Announcements/AnnouncementsPage'));
const DtrDashboardPage = lazy(() => import('./pages/Dashboard/DtrDashboardPage'));

const PageLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '40vh', color: '#64748b' }}>
    Loading...
  </div>
);

const ProtectedRoute = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(isSessionValid);
  const location = useLocation();

  useEffect(() => {
    setIsAuthenticated(isSessionValid());
    const interval = setInterval(() => {
      if (!isSessionValid()) {
        setIsAuthenticated(false);
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [location.pathname]);

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
};

const RoleProtectedRoute = ({ allowedRoles, children }) => {
  const user = getCurrentUser();
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  const role = String(user.role || '').toLowerCase();
  if (!allowedRoles.includes(role)) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center' }}>
        <h2 style={{ color: '#ef4444', marginBottom: '0.5rem' }}>Access Denied</h2>
        <p style={{ color: '#64748b' }}>You do not have permission to view this page.</p>
      </div>
    );
  }
  return children;
};

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

const IndexRedirect = () => {
  const user = getCurrentUser();
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role === 'admin') {
    return <Navigate to="/admin-dtr" replace />;
  }
  if (user.employee_type === 'Fixed') {
    return <Navigate to="/fixed-dtr" replace />;
  }
  return <Navigate to="/dtr" replace />;
};

function App() {
  return (
    <ThemeProvider>
      <NotificationProvider>
        <BrowserRouter>
          <ScrollToTop />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/login" element={<Login />} />

              <Route path="/" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
                <Route index element={<IndexRedirect />} />
                <Route path="dashboard" element={<DtrDashboardPage />} />
                <Route path="dtr" element={<DtrPage />} />
                <Route path="fixed-dtr" element={<FixedDtrPage />} />
                <Route
                  path="admin-dtr"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><AdminDtrPage /></RoleProtectedRoute>}
                />
                <Route path="calendar" element={<CalendarPage />} />
                <Route
                  path="calendar/requests"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><ApprovalRequestsPage /></RoleProtectedRoute>}
                />
                <Route path="calendar/my-requests" element={<MyRequestsPage />} />
                <Route
                  path="calendar/tracker"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><ScheduleTrackerPage /></RoleProtectedRoute>}
                />
                <Route
                  path="employees"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><EmployeeManagement /></RoleProtectedRoute>}
                />
                <Route path="profile" element={<ProfilePage />} />
                <Route
                  path="logs"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><SystemLogsPage /></RoleProtectedRoute>}
                />
                <Route path="leave-tracker" element={<LeaveTracker />} />
                <Route
                  path="leave-management"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><LeaveManagement /></RoleProtectedRoute>}
                />
                <Route path="chat" element={<ChatPage />} />
                <Route
                  path="recycle-bin"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><RecycleBinPage /></RoleProtectedRoute>}
                />
                <Route
                  path="sent-emails"
                  element={<RoleProtectedRoute allowedRoles={['admin']}><SentEmailsPage /></RoleProtectedRoute>}
                />
                <Route path="announcements" element={<AnnouncementsPage />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </NotificationProvider>
    </ThemeProvider>
  );
}

export default App;
