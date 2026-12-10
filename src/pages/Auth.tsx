import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams, Navigate } from 'react-router-dom'
import { Mail, CheckCircle2 } from 'lucide-react'
import { Button, Logo, useToast } from '../components/ui'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { forgetEmail, keepsSignedIn, rememberEmail, rememberedEmail, setKeepSignedIn } from '../lib/remember'

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'
}

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link to="/" aria-label="Home"><Logo /></Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="font-display text-4xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-[15px] text-ink-2">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-sm text-ink-3">{footer}</div>}
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-booth lg:block">
        <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'repeating-linear-gradient(90deg, #6b1f16 0 26px, #8c2a1d 26px 52px)' }} />
        <div className="absolute inset-0 bg-gradient-to-b from-booth/30 via-transparent to-booth" />
        <div className="relative flex h-full items-center justify-center">
          <div className="rotate-[4deg] bg-[#fffdf8] p-4 pb-10 shadow-lift">
            {[0, 1, 2].map((i) => (
              <div key={i} className="mb-3 h-36 w-48 last:mb-0" style={{ background: ['linear-gradient(135deg,#f5a3b7,#f2c14e)', 'linear-gradient(135deg,#9cc0d8,#8fa58a)', 'linear-gradient(135deg,#d9402b,#f2c14e)'][i] }} />
            ))}
            <div className="mt-4 text-center font-hand text-2xl text-ink">say cheese ♡</div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Shown on log in and sign up. Unticked = signed out when the tab closes, and no email remembered. */
function KeepSignedIn({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Keep me signed in on this computer<span className="block text-xs text-ink-3">Untick on a shared or public computer.</span></span>
    </label>
  )
}

export function LoginPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const { user } = useAuth()
  const [saved] = useState(rememberedEmail)
  const [email, setEmail] = useState(saved)
  const [password, setPassword] = useState('')
  const [keep, setKeep] = useState(keepsSignedIn)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (user) return <Navigate to={next} replace />
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    setKeepSignedIn(keep) // decides where the session is stored, so it must come before signing in
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    rememberEmail(email.trim())
    navigate(next, { replace: true })
  }
  const notMe = () => { forgetEmail(); setEmail(''); setPassword('') }
  return (
    <AuthShell title="Welcome back" subtitle="Step back into the booth." footer={<>New to SNAPROOM? <Link to={`/signup${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-ink underline underline-offset-4">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Email</span>
            <input className="field" type="email" name="email" autoComplete="username email" required autoFocus={!saved} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {saved && email === saved && (
            <button type="button" onClick={notMe} className="mt-1 text-xs text-ink-3 underline underline-offset-2 hover:text-ink">Not you? Use another email</button>
          )}
        </div>
        <label className="block"><span className="mb-1.5 flex justify-between text-sm font-medium">Password <Link to="/forgot-password" className="font-normal text-ink-3 hover:text-ink">Forgot?</Link></span>
          <input className="field" type="password" name="password" autoComplete="current-password" required autoFocus={Boolean(saved)} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <KeepSignedIn checked={keep} onChange={setKeep} />
        {error && <p role="alert" className="rounded-xl bg-red/10 px-3 py-2 text-sm text-red-deep">{error}</p>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>Log in</Button>
      </form>
    </AuthShell>
  )
}

export function SignupPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const { user } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [keep, setKeep] = useState(keepsSignedIn)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [checkEmail, setCheckEmail] = useState(false)
  if (user) return <Navigate to={next} replace />
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return setError('Use at least 8 characters for your password.')
    setBusy(true); setError(null)
    setKeepSignedIn(keep)
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password,
      options: { data: { display_name: name.trim().slice(0, 60) }, emailRedirectTo: `${window.location.origin}${next}` },
    })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    rememberEmail(email.trim())
    if (!data.session) return setCheckEmail(true)
    navigate(next, { replace: true })
  }
  if (checkEmail) {
    return (
      <AuthShell title="Check your inbox" subtitle={<>We sent a confirmation link to <strong>{email}</strong>. Open it to activate your account.</>}>
        <Mail className="h-10 w-10 text-red" />
      </AuthShell>
    )
  }
  return (
    <AuthShell title="Make your booth" subtitle="Free account. Private gallery. Your photos stay yours." footer={<>Already have an account? <Link to={`/login${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-ink underline underline-offset-4">Log in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Your name</span>
          <input className="field" autoComplete="name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Aanya" /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Email</span>
          <input className="field" type="email" name="email" autoComplete="username email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Password</span>
          <input className="field" type="password" name="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="mt-1 block text-xs text-ink-3">At least 8 characters.</span></label>
        <KeepSignedIn checked={keep} onChange={setKeep} />
        {error && <p role="alert" className="rounded-xl bg-red/10 px-3 py-2 text-sm text-red-deep">{error}</p>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>Create account</Button>
      </form>
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    setSent(true)
  }
  return (
    <AuthShell title="Forgot your password?" subtitle="We’ll email you a link to choose a new one." footer={<Link to="/login" className="font-medium text-ink underline underline-offset-4">Back to log in</Link>}>
      {sent ? (
        <div className="flex items-start gap-3 rounded-2xl bg-card p-4 shadow-print">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-sage" />
          <p className="text-[15px]">If an account exists for <strong>{email}</strong>, a reset link is on its way. It expires in one hour.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Email</span>
            <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {error && <p role="alert" className="rounded-xl bg-red/10 px-3 py-2 text-sm text-red-deep">{error}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>Send reset link</Button>
        </form>
      )}
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return setError('Use at least 8 characters.')
    if (password !== confirm) return setError('The passwords don’t match.')
    setBusy(true); setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast('success', 'Password updated')
    navigate('/dashboard', { replace: true })
  }
  if (!loading && !user) {
    return (
      <AuthShell title="Link expired" subtitle="This reset link is invalid or has already been used." footer={<Link to="/forgot-password" className="font-medium text-ink underline underline-offset-4">Request a new link</Link>}>
        <span />
      </AuthShell>
    )
  }
  return (
    <AuthShell title="Choose a new password">
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="mb-1.5 block text-sm font-medium">New password</span>
          <input className="field" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Confirm password</span>
          <input className="field" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
        {error && <p role="alert" className="rounded-xl bg-red/10 px-3 py-2 text-sm text-red-deep">{error}</p>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy || loading}>Update password</Button>
      </form>
    </AuthShell>
  )
}
