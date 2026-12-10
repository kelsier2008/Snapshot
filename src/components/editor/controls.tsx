import clsx from 'clsx'
import type { ReactNode } from 'react'

export const SWATCHES = ['#ffffff', '#fffdf8', '#f5efe4', '#1c1a17', '#d9402b', '#f2c14e', '#f5a3b7', '#f7d3da', '#9cc0d8', '#bfe0ff', '#8fa58a', '#dde8d6', '#3a1820', '#284534', '#0e0b14', '#ff3fa4', '#3dffd0', '#e0702c']

export function ColorRow({ value, onChange, swatches = SWATCHES, allowNone, label }: {
  value: string | null; onChange: (c: string | null) => void; swatches?: string[]; allowNone?: boolean; label?: string
}) {
  return (
    <div>
      {label && <div className="label-mono mb-2">{label}</div>}
      <div className="flex flex-wrap items-center gap-1.5">
        {allowNone && (
          <button
            aria-label="No colour"
            onClick={() => onChange(null)}
            className={clsx('relative h-7 w-7 overflow-hidden rounded-full border border-line bg-card', value === null && 'ring-2 ring-red ring-offset-2 ring-offset-card')}
          >
            <span className="absolute left-1/2 top-[-2px] h-[34px] w-[2px] -translate-x-1/2 rotate-45 bg-red" />
          </button>
        )}
        {swatches.map((c) => (
          <button
            key={c}
            aria-label={`Colour ${c}`}
            onClick={() => onChange(c)}
            className={clsx('h-7 w-7 rounded-full border border-ink/10 transition hover:scale-110', value?.toLowerCase() === c && 'ring-2 ring-red ring-offset-2 ring-offset-card')}
            style={{ background: c }}
          />
        ))}
        <label className="relative grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-dashed border-ink/30 text-xs text-ink-3" title="Custom colour">
          +
          <input type="color" value={value && value.length === 7 ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
        </label>
      </div>
    </div>
  )
}

export function SliderRow({ label, value, min, max, step = 1, onChange, format }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string
}) {
  return (
    <label className="block">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium text-ink-2">{label}</span>
        <span className="font-mono text-xs text-ink-3">{format ? format(value) : Math.round(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </label>
  )
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-line/70 px-5 py-4 last:border-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="label-mono !text-ink-2">{title}</h3>
        {action}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

export function ChipButton({ active, onClick, children, className, title }: { active?: boolean; onClick: () => void; children: ReactNode; className?: string; title?: string }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm transition',
        active ? 'border-ink bg-ink text-paper' : 'border-line bg-card text-ink-2 hover:border-ink/40',
        className,
      )}
    >
      {children}
    </button>
  )
}
