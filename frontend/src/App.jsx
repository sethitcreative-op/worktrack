import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import Login from './pages/Login/Login';
import DashboardLayout from './components/layout/DashboardLayout';
import DtrPage from './pages/DTR/DtrPage';
import FixedDtrPage from './pages/DTR/FixedDtrPage';
import AdminDtrPage from './pages/DTR/AdminDtrPage';
import CalendarPage from './pages/Calendar/CalendarPage';
import EmployeeManagement from './pages/Employees/EmployeeManagement';
import ProfilePage from './pages/Profile/ProfilePage';
import ApprovalRequestsPage from './pages/Calendar/ApprovalRequestsPage';
import MyRequestsPage from './pages/Calendar/MyRequestsPage';
import ScheduleTrackerPage from './pages/Calendar/ScheduleTrackerPage';
import SystemLogsPage from './pages/SystemLogs/SystemLogsPage';
import LeaveTracker from './pages/Leaves/LeaveTracker';
import LeaveManagement from './pages/Leaves/LeaveManagement';
import ChatPage from './pages/Chat/ChatPage';
import RecycleBinPage from './pages/Calendar/RecycleBinPage';
import SentEmailsPage from './pages/SentEmails/SentEmailsPage';
import AnnouncementsPage from './pages/Announcements/AnnouncementsPage';
import DtrDashboardPage from './pages/Dashboard/DtrDashboardPage';
import { NotificationProvider } from './context/NotificationContext';
import { ThemeProvider } from './context/ThemeContext';

const ProtectedRoute = ({ children }) => {
  const checkAuth = () => {
    const token = localStorage.getItem('token');
    const tokenExpiry = localStorage.getItem('tokenExpiry');
    const now = new Date().getTime();

    if (!token || !tokenExpiry || now >= parseInt(tokenExpiry, 10)) {
      if (token) {
        // Token exists but is expired or missing expiry
        localStorage.removeItem('token');
        localStorage.removeItem('tokenExpiry');
        localStorage.removeItem('user');
      }
      return false;
    }
    return true;
  };

  const [isAuthenticated, setIsAuthenticated] = useState(checkAuth());
  const location = useLocation();

  useEffect(() => {
    const authStatus = checkAuth();
    setIsAuthenticated(authStatus);

    // Periodically check if the token has expired while idle (every 1 minute)
    const interval = setInterval(() => {
      const currentAuth = checkAuth();
      if (!currentAuth) {
        setIsAuthenticated(false);
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [location.pathname]);

  if (!isAuthenticated) {
    return <Navigate to="/login" />;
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
  const user = JSON.parse(localStorage.getItem('user'));
  if (user?.role === 'admin') {
    return <Navigate to="/admin-dtr" />;
  }
  if (user?.employee_type === 'Fixed') {
    return <Navigate to="/fixed-dtr" />;
  }
  return <Navigate to="/dtr" />;
};

function App() {
  return (
    <ThemeProvider>
      <NotificationProvider>
        <BrowserRouter>
          <ScrollToTop />
          <Routes>
            <Route path="/login" element={<Login />} />

            {/* Protected Routes */}
            <Route path="/" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
              <Route index element={<IndexRedirect />} />
              <Route path="dashboard" element={<DtrDashboardPage />} />
              <Route path="dtr" element={<DtrPage />} />
              <Route path="fixed-dtr" element={<FixedDtrPage />} />
              <Route path="admin-dtr" element={<AdminDtrPage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="calendar/requests" element={<ApprovalRequestsPage />} />
              <Route path="calendar/my-requests" element={<MyRequestsPage />} />
              <Route path="calendar/tracker" element={<ScheduleTrackerPage />} />
              <Route path="employees" element={<EmployeeManagement />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="logs" element={<SystemLogsPage />} />
              <Route path="leave-tracker" element={<LeaveTracker />} />
              <Route path="leave-management" element={<LeaveManagement />} />
              <Route path="chat" element={<ChatPage />} />
              <Route path="recycle-bin" element={<RecycleBinPage />} />
              <Route path="sent-emails" element={<SentEmailsPage />} />
              <Route path="announcements" element={<AnnouncementsPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </NotificationProvider>
    </ThemeProvider>
  );
}

export default App;
