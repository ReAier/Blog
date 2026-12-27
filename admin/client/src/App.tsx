import { lazy } from 'react';
import { Navigate, RouterProvider, createBrowserRouter } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ErrorBlock } from './components/ui';
import { useAuth } from './context/AuthContext';
import { ConfirmDialogProvider } from './context/ConfirmDialogContext';
import { LoginPage } from './pages/LoginPage';

// Resolve the session before requesting a protected page, including deep links to the editors.
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const PostsPage = lazy(() => import('./pages/PostsPage').then((m) => ({ default: m.PostsPage })));
const PostEditorPage = lazy(() => import('./pages/PostEditorPage').then((m) => ({ default: m.PostEditorPage })));
const ClipsPage = lazy(() => import('./pages/ClipsPage').then((m) => ({ default: m.ClipsPage })));
const ClipEditorPage = lazy(() => import('./pages/ClipEditorPage').then((m) => ({ default: m.ClipEditorPage })));
const ImagesPage = lazy(() => import('./pages/ImagesPage').then((m) => ({ default: m.ImagesPage })));
const BackupsPage = lazy(() => import('./pages/BackupsPage').then((m) => ({ default: m.BackupsPage })));
const PublishPage = lazy(() => import('./pages/PublishPage').then((m) => ({ default: m.PublishPage })));
const SecurityPage = lazy(() => import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const TrashPage = lazy(() => import('./pages/TrashPage').then((m) => ({ default: m.TrashPage })));

function SessionRoute({ login = false }: { login?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="app-loading" role="status"><span className="loader" /><p>正在核对会话…</p></div>;
  if (login) return user ? <Navigate to="/" replace /> : <LoginPage />;
  return user ? <AppShell /> : <Navigate to="/login" replace />;
}

const router = createBrowserRouter([
  { path: '/login', element: <SessionRoute login /> },
  {
    path: '/',
    element: <SessionRoute />,
    children: [{
      errorElement: <ErrorBlock message="页面加载失败，请刷新后重试。" onRetry={() => window.location.reload()} />,
      children: [
        { index: true, element: <DashboardPage /> },
        { path: '/posts', element: <PostsPage /> },
        { path: '/posts/:slug', element: <PostEditorPage /> },
        { path: '/clips', element: <ClipsPage /> },
        { path: '/clips/:slug', element: <ClipEditorPage /> },
        { path: '/images', element: <ImagesPage /> },
        { path: '/backups', element: <BackupsPage /> },
        { path: '/publish', element: <PublishPage /> },
        { path: '/security', element: <SecurityPage /> },
        { path: '/trash', element: <TrashPage /> },
      ],
    }],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  return <ConfirmDialogProvider><RouterProvider router={router} /></ConfirmDialogProvider>;
}
