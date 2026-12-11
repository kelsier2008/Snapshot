import { lazy, Suspense, type ReactNode } from 'react'
import { Route, Routes } from 'react-router-dom'
import { AppLayout, RequireAuth } from './components/AppLayout'
import { Spinner } from './components/ui'
import { isConfigured } from './lib/supabase'
import { LandingPage, NotFoundPage } from './pages/Landing'
import { LoginPage, SignupPage, ForgotPasswordPage, ResetPasswordPage } from './pages/Auth'

// Heavier, canvas-based screens load on demand.
const BoothPage = lazy(() => import('./pages/Booth').then((m) => ({ default: m.BoothPage })))
const NewEditPage = lazy(() => import('./pages/EditorPages').then((m) => ({ default: m.NewEditPage })))
const EditProjectPage = lazy(() => import('./pages/EditorPages').then((m) => ({ default: m.EditProjectPage })))
const EditTemplatePage = lazy(() => import('./pages/EditorPages').then((m) => ({ default: m.EditTemplatePage })))
const CreatePage = lazy(() => import('./pages/EditorPages').then((m) => ({ default: m.CreatePage })))
const DashboardPage = lazy(() => import('./pages/Gallery').then((m) => ({ default: m.DashboardPage })))
const GalleryPage = lazy(() => import('./pages/Gallery').then((m) => ({ default: m.GalleryPage })))
const RoomsPage = lazy(() => import('./pages/Rooms').then((m) => ({ default: m.RoomsPage })))
const RoomPage = lazy(() => import('./pages/Rooms').then((m) => ({ default: m.RoomPage })))
const JoinRoomPage = lazy(() => import('./pages/Rooms').then((m) => ({ default: m.JoinRoomPage })))
const CommunityPage = lazy(() => import('./pages/Community').then((m) => ({ default: m.CommunityPage })))
const CommunityTemplatePage = lazy(() => import('./pages/Community').then((m) => ({ default: m.CommunityTemplatePage })))
const AdminPage = lazy(() => import('./pages/Community').then((m) => ({ default: m.AdminPage })))
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })))
const MessagesPage = lazy(() => import('./pages/Messages').then((m) => ({ default: m.MessagesPage })))
const JoinGroupPage = lazy(() => import('./pages/Messages').then((m) => ({ default: m.JoinGroupPage })))
const MemoryWallPage = lazy(() => import('./pages/MemoryWall').then((m) => ({ default: m.MemoryWallPage })))
const FriendsPage = lazy(() => import('./pages/Friends').then((m) => ({ default: m.FriendsPage })))
const ProfilePage = lazy(() => import('./pages/Friends').then((m) => ({ default: m.ProfilePage })))
const InvitePage = lazy(() => import('./pages/Friends').then((m) => ({ default: m.InvitePage })))
const SharedViewPage = lazy(() => import('./pages/Shared').then((m) => ({ default: m.SharedViewPage })))

const auth = (el: ReactNode) => <RequireAuth>{el}</RequireAuth>

function NotConfigured() {
  return (
    <div className="mx-auto max-w-lg px-6 py-24">
      <h1 className="font-display text-3xl font-semibold">SNAPROOM isn’t connected yet</h1>
      <p className="mt-4 text-ink-2">On Vercel, connect the Supabase integration (Project → Storage → Supabase) and redeploy. Locally, run <code className="font-mono">./start-local.sh</code>, or set <code className="font-mono">VITE_SUPABASE_URL</code> and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in <code className="font-mono">.env.local</code>. See README.md.</p>
    </div>
  )
}

export default function App() {
  if (!isConfigured) return <NotConfigured />
  return (
    <Suspense fallback={<Spinner label="Loading" />}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/s/:token" element={<SharedViewPage />} />

        {/* Full-screen studio views */}
        <Route path="/booth" element={<BoothPage />} />
        <Route path="/edit/new" element={<NewEditPage />} />
        <Route path="/edit/:id" element={auth(<EditProjectPage />)} />
        <Route path="/templates/:id/edit" element={auth(<EditTemplatePage />)} />

        <Route element={<AppLayout />}>
          <Route path="/create" element={<CreatePage />} />
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/community/:id" element={<CommunityTemplatePage />} />
          <Route path="/dashboard" element={auth(<DashboardPage />)} />
          <Route path="/gallery" element={auth(<GalleryPage />)} />
          <Route path="/rooms" element={auth(<RoomsPage />)} />
          <Route path="/rooms/:id" element={auth(<RoomPage />)} />
          <Route path="/join/:code" element={auth(<JoinRoomPage />)} />
          <Route path="/messages" element={auth(<MessagesPage />)} />
          <Route path="/messages/join/:code" element={auth(<JoinGroupPage />)} />
          <Route path="/messages/:id" element={auth(<MessagesPage />)} />
          <Route path="/messages/:id/wall" element={auth(<MemoryWallPage />)} />
          <Route path="/friends" element={auth(<FriendsPage />)} />
          <Route path="/friends/:tab" element={auth(<FriendsPage />)} />
          <Route path="/u/:handle" element={auth(<ProfilePage />)} />
          {/* invitation links open before signing in: the page itself offers sign-up / log-in */}
          <Route path="/invite/:token" element={<InvitePage />} />
          <Route path="/settings" element={auth(<SettingsPage />)} />
          <Route path="/admin" element={auth(<AdminPage />)} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
