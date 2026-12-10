import { Link, Navigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Camera, Users, Sparkles, QrCode, Lock, Layers, ArrowRight } from 'lucide-react'
import { ButtonLink, Logo, Spinner } from '../components/ui'
import { THEMES } from '../lib/themes'
import { LayoutMini } from '../components/LayoutMini'
import { useAuth } from '../lib/auth'

const GRADS = [
  'linear-gradient(135deg,#f5a3b7,#f2c14e)', 'linear-gradient(160deg,#9cc0d8,#8fa58a)',
  'linear-gradient(135deg,#d9402b,#f2c14e)', 'linear-gradient(200deg,#312a24,#9cc0d8)',
]

function Strip({ tilt, count, caption, className }: { tilt: number; count: number; caption: string; className?: string }) {
  return (
    <div className={`bg-[#fffdf8] p-3 pb-9 shadow-lift ${className ?? ''}`} style={{ rotate: `${tilt}deg` }}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="mb-2 h-24 w-32 last:mb-0 sm:h-28 sm:w-40" style={{ background: GRADS[i % GRADS.length] }} />
      ))}
      <div className="mt-3 text-center font-hand text-xl text-ink">{caption}</div>
    </div>
  )
}

export function LandingPage() {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (user) return <Navigate to="/dashboard" replace />
  return (
    <div className="min-h-[100dvh]">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <div className="flex items-center gap-2">
          <span className="hidden sm:block"><ButtonLink to="/community" variant="ghost" size="sm">Community</ButtonLink></span>
          <ButtonLink to="/login" variant="ghost" size="sm">Log in</ButtonLink>
          <ButtonLink to="/signup" variant="ink" size="sm">Sign up</ButtonLink>
        </div>
      </header>

      {/* Hero — the booth */}
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
        <div>
          <div className="label-mono">Digital photo booth · est. 2026</div>
          <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">
            Step inside.<br /><em className="font-normal text-red">Strike a pose.</em>
          </h1>
          <p className="mt-6 max-w-lg text-lg text-ink-2">
            A real photo booth in your browser. Shoot one frame or twelve, drop them into fifteen hand-made themes, decorate every inch — then share a strip with a QR code, or shoot together with friends in other cities.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to="/booth" variant="primary" size="lg"><Camera className="h-5 w-5" /> Start the booth</ButtonLink>
            <ButtonLink to="/signup" variant="outline" size="lg">Create a free account</ButtonLink>
          </div>
          <p className="mt-4 text-sm text-ink-3">Try it without an account. Sign up when you want to save.</p>
        </div>
        <div className="relative mx-auto flex h-[460px] w-full max-w-md items-center justify-center sm:h-[540px]">
          <div className="absolute inset-x-6 inset-y-0 overflow-hidden rounded-[2rem] bg-booth shadow-lift">
            <div className="absolute inset-0 opacity-40" style={{ backgroundImage: 'repeating-linear-gradient(90deg,#6b1f16 0 22px,#8c2a1d 22px 44px)' }} />
            <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/60" />
            <div className="absolute left-1/2 top-5 -translate-x-1/2 rounded-md border-2 border-butter px-3 py-0.5 font-mono text-sm tracking-[0.35em] text-butter">PHOTOS</div>
          </div>
          <motion.div initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2, duration: 0.8, ease: 'easeOut' }} className="relative -mr-10">
            <Strip tilt={-6} count={3} caption="best night ♡" />
          </motion.div>
          <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 30, opacity: 1 }} transition={{ delay: 0.45, duration: 0.8, ease: 'easeOut' }} className="relative">
            <Strip tilt={5} count={4} caption="us, again" />
          </motion.div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-line bg-card/60">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-3">
          {[
            ['01', 'Pick your shots', 'One photo or twelve, strips, grids, polaroids or mosaics. The layout builds itself around your count.'],
            ['02', 'Shoot or upload', 'Front or back camera, 3-5-10 second countdowns, flash, retakes. Or drop in photos you already love.'],
            ['03', 'Make it yours', 'Filters, stickers, doodles, signatures and type — then download, print, or share by QR.'],
          ].map(([n, t, b]) => (
            <div key={n}>
              <div className="font-mono text-sm text-red">{n}</div>
              <h3 className="mt-2 font-display text-2xl font-semibold">{t}</h3>
              <p className="mt-2 text-ink-2">{b}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Themes */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="label-mono">Fifteen themes</div>
            <h2 className="mt-2 font-display text-4xl font-semibold tracking-tight">From mall booth to Seoul four-cut.</h2>
          </div>
          <Link to="/booth" className="inline-flex items-center gap-1 font-medium hover:underline">Try them all <ArrowRight className="h-4 w-4" /></Link>
        </div>
        <div className="-mx-4 mt-10 flex gap-5 overflow-x-auto px-4 pb-4 scroll-thin">
          {THEMES.map((t) => (
            <Link key={t.id} to={`/booth?theme=${t.id}`} className="group w-40 shrink-0">
              <div className="rounded-2xl p-4 shadow-print transition group-hover:-translate-y-1" style={{ background: t.swatch.bg }}>
                <LayoutMini kind={t.preferredLayout} count={t.preferredLayout === 'polaroid' ? 1 : 4} theme={t} className="mx-auto h-40" />
              </div>
              <div className="mt-3 text-sm font-medium">{t.name}</div>
              <div className="text-xs text-ink-3">{t.blurb}</div>
            </Link>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="bg-booth text-paper">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="max-w-2xl font-display text-4xl font-semibold tracking-tight">Everything a booth does. Plus the things it never could.</h2>
          <div className="mt-12 grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
            {[
              [Users, 'Shared booths', 'Invite friends by link or QR. Everyone’s shots land in one room, live — across cities, networks and devices.'],
              [Sparkles, 'Build your own booth', 'Start from a blank canvas, place frames anywhere, save it as your own template and reuse it.'],
              [Layers, 'A real editor', 'Crop, zoom, rotate, filters, brightness and contrast, stickers, doodles, borders and backgrounds.'],
              [QrCode, 'QR sharing', 'Private links with expiry, downloads on or off, and a kill switch that works instantly.'],
              [Camera, 'Community templates', 'Use designs made by others. You always get your own copy — the original stays untouched.'],
              [Lock, 'Private by default', 'Your photos live in private storage. Nothing is shared until you choose to share it.'],
            ].map(([Icon, t, b]) => {
              const I = Icon as typeof Users
              return (
                <div key={t as string} className="bg-booth-2 p-7">
                  <I className="h-6 w-6 text-butter" />
                  <h3 className="mt-4 text-lg font-semibold">{t as string}</h3>
                  <p className="mt-1.5 text-[15px] text-paper/65">{b as string}</p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 py-24 text-center sm:px-6">
        <h2 className="font-display text-5xl font-semibold tracking-tight">The curtain’s open.</h2>
        <p className="mt-4 text-lg text-ink-2">Free to use. Your photos stay yours.</p>
        <div className="mt-8 flex justify-center gap-3">
          <ButtonLink to="/booth" variant="primary" size="lg"><Camera className="h-5 w-5" /> Start the booth</ButtonLink>
          <ButtonLink to="/signup" variant="outline" size="lg">Sign up</ButtonLink>
        </div>
      </section>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm text-ink-3 sm:flex-row sm:justify-between sm:px-6">
          <Logo className="scale-90 opacity-70" />
          <span>Private by default. Your photos are yours.</span>
        </div>
      </footer>
    </div>
  )
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center text-center">
      <div className="font-mono text-sm text-red">404</div>
      <h1 className="mt-3 font-display text-5xl font-semibold">Wrong booth.</h1>
      <p className="mt-3 text-ink-2">This page doesn’t exist, or it was moved.</p>
      <ButtonLink to="/" variant="ink" className="mt-8">Back to the start</ButtonLink>
    </div>
  )
}
