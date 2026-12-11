import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import clsx from 'clsx'
import { X, Check, AlertCircle, Loader2 } from 'lucide-react'
import { Link } from 'react-router-dom'

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------
type Variant = 'primary' | 'ink' | 'ghost' | 'outline' | 'danger' | 'light'
const variants: Record<Variant, string> = {
  primary: 'bg-red text-white hover:bg-red-deep shadow-[0_1px_0_rgb(0_0_0/0.1),inset_0_1px_0_rgb(255_255_255/0.15)]',
  ink: 'bg-ink text-paper hover:bg-ink-2',
  ghost: 'text-ink hover:bg-ink/5',
  outline: 'border border-line bg-card text-ink hover:border-ink',
  danger: 'border border-red/30 bg-card text-red hover:bg-red hover:text-white',
  light: 'bg-paper/10 text-paper hover:bg-paper/20 border border-paper/15',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg' | 'icon'
  loading?: boolean
}

export function Button({ variant = 'ink', size = 'md', loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        size === 'sm' && 'h-9 px-3.5 text-sm',
        size === 'md' && 'h-11 px-5 text-[15px]',
        size === 'lg' && 'h-14 px-7 text-base',
        size === 'icon' && 'h-10 w-10',
        variants[variant],
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

export function ButtonLink({ to, variant = 'ink', size = 'md', className, children }: { to: string; variant?: Variant; size?: 'sm' | 'md' | 'lg'; className?: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={clsx(
        'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition active:scale-[0.98]',
        size === 'sm' && 'h-9 px-3.5 text-sm',
        size === 'md' && 'h-11 px-5 text-[15px]',
        size === 'lg' && 'h-14 px-7 text-base',
        variants[variant],
        className,
      )}
    >
      {children}
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------
export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-2', className)}>
      <span className={clsx('relative grid h-8 w-7 place-items-center rounded-[5px] border-2', light ? 'border-paper bg-paper' : 'border-ink bg-card')}>
        <span className="h-4 w-4 rounded-[2px] bg-red" />
        <span className={clsx('absolute bottom-0.5 h-0.5 w-3 rounded', light ? 'bg-ink/30' : 'bg-ink/20')} />
      </span>
      <span className={clsx('font-display text-[22px] font-black tracking-tight', light ? 'text-paper' : 'text-ink')}>
        snap<span className="text-red">room</span>
      </span>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
export function Modal({ open, onClose, title, children, wide, dark }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean; dark?: boolean }) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.activeElement as HTMLElement | null
    setTimeout(() => panel.current?.querySelector<HTMLElement>('input,button,textarea,select')?.focus(), 30)
    return () => {
      window.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-ink/50 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className={clsx(
              'relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl p-6 shadow-lift sm:rounded-3xl scroll-thin',
              wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
              dark ? 'bg-booth-2 text-paper booth-scope' : 'bg-card',
            )}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              {title ? <h2 id={titleId} className="font-display text-2xl font-semibold leading-tight">{title}</h2> : <span />}
              <button onClick={onClose} aria-label="Close" className={clsx('-mr-2 -mt-1 rounded-full p-2 transition', dark ? 'hover:bg-paper/10' : 'hover:bg-ink/5')}>
                <X className="h-5 w-5" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** Promise-free confirm dialog. */
export function ConfirmModal({ open, onClose, onConfirm, title, body, confirmLabel = 'Delete', danger = true, loading }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="text-[15px] text-ink-2">{body}</div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'primary' : 'ink'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
interface Toast { id: number; kind: 'success' | 'error' | 'info'; text: string }
const ToastContext = createContext<(kind: Toast['kind'], text: string) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-3), { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ y: 20, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: 8 }}
              className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-full bg-ink px-4 py-2.5 text-sm text-paper shadow-lift"
            >
              {t.kind === 'success' && <Check className="h-4 w-4 shrink-0 text-sage" />}
              {t.kind === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-red" />}
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}
export const useToast = () => useContext(ToastContext)

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------
export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center gap-3 py-16 text-ink-3', className)} role="status">
      <div className="relative h-10 w-8">
        <div className="absolute inset-0 animate-pulse rounded-[4px] border-2 border-current" />
        <div className="absolute inset-x-1.5 top-1.5 h-4 animate-[develop_1.4s_ease-in-out_infinite_alternate] rounded-[2px] bg-red/70" />
      </div>
      {label && <span className="label-mono">{label}</span>}
    </div>
  )
}

export function EmptyState({ icon, title, body, action, dark }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode; dark?: boolean }) {
  return (
    <div className={clsx('flex flex-col items-center rounded-3xl border border-dashed px-6 py-14 text-center', dark ? 'border-paper/15' : 'border-line')}>
      {icon && (
        <div className={clsx('mb-4 grid h-16 w-14 rotate-[-4deg] place-items-center rounded-md border-2 shadow-print', dark ? 'border-paper/20 bg-booth-3 text-paper/70' : 'border-ink/10 bg-card text-ink-3')}>
          {icon}
        </div>
      )}
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      {body && <p className={clsx('mt-1.5 max-w-sm text-[15px]', dark ? 'text-paper/60' : 'text-ink-3')}>{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Avatar({ url, name, size = 36, className }: { url?: string | null; name: string; size?: number; className?: string }) {
  const initials = name.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase() || '?'
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
  const bg = ['bg-butter', 'bg-blush', 'bg-sky', 'bg-sage'][hue]
  return url ? (
    <img src={url} alt="" width={size} height={size} className={clsx('shrink-0 rounded-full object-cover ring-2 ring-card', className)} style={{ width: size, height: size }} />
  ) : (
    <span className={clsx('grid shrink-0 place-items-center rounded-full font-semibold text-ink ring-2 ring-card', bg, className)} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials}
    </span>
  )
}

export function Segmented<T extends string>({ value, options, onChange, dark, className }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; dark?: boolean; className?: string }) {
  return (
    <div className={clsx('inline-flex max-w-full overflow-x-auto rounded-full p-1 scroll-thin', dark ? 'bg-booth-3' : 'bg-paper-2', className)} role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition',
            value === o.value ? (dark ? 'bg-paper text-ink' : 'bg-card text-ink shadow-print') : dark ? 'text-paper/60 hover:text-paper' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint, dark }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; dark?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-[15px] font-medium">{label}</span>
        {hint && <span className={clsx('block text-sm', dark ? 'text-paper/50' : 'text-ink-3')}>{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-red' : dark ? 'bg-booth-3' : 'bg-line')}
      >
        <span className={clsx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </label>
  )
}

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <div className="label-mono mb-2">{eyebrow}</div>}
        <h1 className="font-display text-[34px] font-semibold leading-[1.05] tracking-tight sm:text-[44px]">{title}</h1>
        {children && <p className="mt-2 max-w-xl text-[15px] text-ink-2">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
