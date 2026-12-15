import { useEffect, useLayoutEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import AuthPage from './pages/AuthPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import TasksPage from './pages/TasksPage';

export default function App() {
  const { user, loading, passwordRecovery } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // A reset link always lands on /reset-password, but if Supabase ever sends it to the home page
  // instead (e.g. the address isn't on its allowed list), still take the user to "choose a new password".
  useEffect(() => {
    if (passwordRecovery && pathname !== '/reset-password') navigate('/reset-password', { replace: true });
  }, [passwordRecovery]); // only when it turns on, so the user can still leave the page afterwards

  // Team mode has its own colours ([data-mode='team'] in styles.css). A layout effect, so the colours
  // change in the same frame as the page (index.html also sets them before the first paint).
  const teamColours = Boolean(user) && pathname === '/team';
  useLayoutEffect(() => {
    document.documentElement.dataset.mode = teamColours ? 'team' : 'personal';
  }, [teamColours]);

  if (loading) {
    return (
      <div className="center full">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage mode="login" />} />
      <Route path="/signup" element={user ? <Navigate to="/" replace /> : <AuthPage mode="signup" />} />
      <Route path="/forgot-password" element={user ? <Navigate to="/" replace /> : <ForgotPasswordPage />} />
      {/* Not redirected when logged in: opening the emailed reset link logs you in before you pick a new password. */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* Personal mode (/) and Team mode (/team) are one page, so switching keeps the sidebar and tasks loaded. */}
      <Route path="/" element={user ? <TasksPage user={user} /> : <Navigate to="/login" replace />}>
        <Route index />
        <Route path="team" />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
