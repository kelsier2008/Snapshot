import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, Navigate } from 'react-router-dom'
import clsx from 'clsx'
import { Camera, Images, LayoutGrid, Users, Sparkles, Settings, LogOut, Menu as MenuIcon, X, Shield, Compass, Mail, Heart } from 'lucide-react'
import { Avatar, Logo, ButtonLink, Spinner } from './ui'
import { useAuth, displayName } from '../lib/auth'
import { avatarUrl } from '../lib/api'
import { useMessaging } from '../lib/messaging'
import { NotificationBell } from './messages/extras'

const NAV = [
  { to: '/dashboard', label: 'Home', icon: LayoutGrid },
  { to: '/booth', label: 'Photo booth', icon: Camera },
  { to: '/create', label: 'Create booth', icon: Sparkles },
  { to: '/messages', label: 'Messages', icon: Mail },
  { to: '/friends', label: 'Friends', icon: Heart },
  { to: '/rooms', label: 'Shared booth', icon: Users },
  { to: '/community', label: 'Community', icon: Compass },
  { to: '/gallery', label: 'Gallery', icon: Images },
]

export function AppLayout() {
  const { user, profile, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  const { unreadChats, pendingRequests } = useMessaging()
  const nav = user ? NAV : NAV.filter((n) => ['/booth', '/create', '/community'].includes(n.to))
  // the chat screen fills the window (its own panes scroll); everything else is a normal page
  const fullHeight = /^\/messages(\/(?!join\/)[^/]+)?\/?$/.test(loc.pathname)
  const pill = (n: number, label: string, testId: string) => (
    <span className="ml-1 inline-grid h-4 min-w-4 place-items-center rounded-full bg-red px-1 font-mono text-[10px] font-bold text-white" aria-label={label} data-testid={testId}>{n > 9 ? '9+' : n}</span>
  )
  const badge = (to: string) => {
    if (to === '/messages' && unreadChats > 0) return pill(unreadChats, `${unreadChats} unread`, 'nav-unread')
    if (to === '/friends' && pendingRequests > 0) return pill(pendingRequests, `${pendingRequests} friend request${pendingRequests === 1 ? '' : 's'}`, 'nav-requests')
    return null
  }
  return (
    <div className={clsx(fullHeight ? 'flex h-[100dvh] flex-col overflow-hidden' : 'min-h-[100dvh]')}>
      <header className="sticky top-0 z-40 shrink-0 border-b border-line/80 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link to={user ? '/dashboard' : '/'} aria-label="SNAPROOM home"><Logo /></Link>
          <nav className="hidden flex-1 items-center gap-0.5 xl:flex" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => clsx('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1.5 text-[14px] font-medium transition', isActive ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-ink/5')}>
                {n.label}{badge(n.to)}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {user ? (
              <>
                <NotificationBell />
                {profile?.is_admin && <NavLink to="/admin" className="hidden rounded-full p-2 text-ink-3 hover:bg-ink/5 sm:block" title="Moderation"><Shield className="h-5 w-5" /></NavLink>}
                <Link to="/settings" title="Settings" className="flex items-center gap-2 rounded-full p-1 hover:bg-ink/5 sm:pr-3 xl:pr-1">
                  <Avatar url={avatarUrl(profile?.avatar_path)} name={displayName(profile)} size={32} />
                  <span className="hidden whitespace-nowrap text-sm font-medium sm:inline xl:hidden">{displayName(profile)}</span>
                </Link>
              </>
            ) : (
              <>
                <ButtonLink to="/login" variant="ghost" size="sm">Log in</ButtonLink>
                <ButtonLink to="/signup" variant="ink" size="sm">Sign up</ButtonLink>
              </>
            )}
            <button className="rounded-full p-2 hover:bg-ink/5 xl:hidden" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
              {open ? <X className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {open && (
          <nav className="border-t border-line bg-paper px-4 pb-4 pt-2 xl:hidden" aria-label="Mobile">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => clsx('flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium', isActive ? 'bg-ink text-paper' : 'text-ink-2')}>
                <n.icon className="h-5 w-5" /> {n.label}{badge(n.to)}
              </NavLink>
            ))}
            {user && (
              <>
                <NavLink to="/settings" className="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-ink-2"><Settings className="h-5 w-5" /> Settings</NavLink>
                {profile?.is_admin && <NavLink to="/admin" className="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-ink-2"><Shield className="h-5 w-5" /> Moderation</NavLink>}
                <button onClick={signOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-ink-2"><LogOut className="h-5 w-5" /> Log out</button>
              </>
            )}
          </nav>
        )}
      </header>
      {fullHeight ? (
        <main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col sm:px-6 sm:py-4">
          <Outlet />
        </main>
      ) : (
        <main className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 sm:pt-12">
          <Outlet />
        </main>
      )}
      {!fullHeight && <footer className="border-t border-line/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Logo className="scale-90 opacity-70" />
          <span>Private by default. Your photos are yours.</span>
        </div>
      </footer>}
    </div>
  )
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading, signedOut } = useAuth()
  const loc = useLocation()
  if (loading) return <Spinner label="Loading" />
  // someone who just logged out goes home; anyone else is asked to log in and comes back here
  if (!user) return <Navigate to={signedOut ? '/' : `/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <>{children}</>
}
