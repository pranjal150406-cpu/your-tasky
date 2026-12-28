import { useEffect, useLayoutEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import AppSkeleton, { hasShapes } from './components/AppSkeleton';
import { modeOf } from './components/ModeSwitch';
import { useAuth } from './context/AuthContext';
import AuthPage from './pages/AuthPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import LegalPage from './pages/LegalPage';
import JoinPage from './pages/JoinPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import TasksPage from './pages/TasksPage';
import { savedUser } from './services/auth';
import { getPendingInvite } from './utils/pendingInvite';

/** Where to go once logged in: back to the invite link they opened before logging in, or home. */
function afterLogin(): string {
  const invite = getPendingInvite();
  return invite ? `/join/${invite.code}` : '/';
}

export default function App() {
  const { user, loading, passwordRecovery } = useAuth();
  const navigate = useNavigate();
  const { pathname, search, hash, state } = useLocation() as { pathname: string; search: string; hash: string; state: { newLink?: boolean } | null };
  // Until the server has said who's logged in: whose login is kept in this browser. Their page stands there already then.
  const [kept] = useState(() => (hasShapes(pathname, search + hash) ? savedUser() : null));
  const opening = loading && hasShapes(pathname, search + hash) ? kept : null;

  // A reset link always lands on /reset-password, but if Supabase ever sends it to the home page
  // instead (e.g. the address isn't on its allowed list), still take the user to "choose a new password".
  useEffect(() => {
    if (passwordRecovery && pathname !== '/reset-password') navigate('/reset-password', { replace: true });
  }, [passwordRecovery]); // only when it turns on, so the user can still leave the page afterwards

  // Opened an invite link, then logged in with Google (which always comes back to the home page)
  // or an email link: take them back to the invite. The invite page forgets it once they're there.
  const userId = user?.id;
  useEffect(() => {
    // (Not from /reset-password: that would take the page away before the new password is saved, on a refresh.)
    if (!userId || passwordRecovery || pathname === '/reset-password' || pathname.startsWith('/join/')) return;
    if (pathname === '/privacy' || pathname === '/terms') return; // reading those, in a tab of their own
    const target = afterLogin();
    if (target !== '/') navigate(target, { replace: true });
  }, [userId]); // only when someone logs in

  // Team mode has its own colours ([data-mode='team'] in styles.css). A layout effect, so the colours
  // change in the same frame as the page (index.html also sets them before the first paint).
  // Invite pages are teal for everyone; the rest of Team mode only once logged in.
  const teamColours = modeOf(pathname) === 'team' && (Boolean(user ?? opening) || pathname.startsWith('/join/'));
  useLayoutEffect(() => {
    document.documentElement.dataset.mode = teamColours ? 'team' : 'personal';
  }, [teamColours]);

  if (opening) return <AppSkeleton user={opening} />;
  if (loading) {
    return (
      <div className="center full">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={afterLogin()} replace /> : <AuthPage mode="login" />} />
      <Route path="/signup" element={user ? <Navigate to={afterLogin()} replace /> : <AuthPage mode="signup" />} />
      {/* Logged in, only from an expired reset link's "Send a new link" (small pages review #2). */}
      <Route path="/forgot-password" element={user && !state?.newLink ? <Navigate to="/" replace /> : <ForgotPasswordPage />} />
      {/* Not redirected when logged in: opening the emailed reset link logs you in before you pick a new password. */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* An invite link. Works logged out too: it shows the team and how to join. */}
      <Route path="/join/:code" element={<JoinPage />} />
      {/* For everyone, logged in or not. */}
      <Route path="/privacy" element={<LegalPage page="privacy" />} />
      <Route path="/terms" element={<LegalPage page="terms" />} />
      {/* Personal mode (/) and Team mode (/team, /team/<id>, …) are one page, so switching keeps the sidebar and tasks loaded.
          TasksPage draws what each address shows, so these have no content of their own (null, not left out:
          left out, React Router warns about an "empty page" in the console). */}
      <Route path="/" element={user ? <TasksPage user={user} /> : <Navigate to="/login" replace />}>
        <Route index element={null} />
        <Route path="team" element={null} />
        {/* "Given to me", "Tasks I gave" and "Chats" (fixed names win over a team id). */}
        <Route path="team/to-me" element={null} />
        <Route path="team/by-me" element={null} />
        <Route path="team/chats" element={null} />
        {/* Settings, in the mode you opened it from (so the colours and the sidebar stay the same). */}
        <Route path="settings" element={null} />
        <Route path="team/settings" element={null} />
        <Route path="team/:teamId" element={null} />
        <Route path="team/:teamId/members" element={null} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
