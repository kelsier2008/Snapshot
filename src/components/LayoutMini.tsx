import { useMemo } from 'react'
import { computeGeometry } from '../lib/layouts'
import type { LayoutKind, Theme } from '../lib/themes'

/** Small SVG preview of a generated layout, used by the booth and the landing page. */
export function LayoutMini({ kind, count, theme, className }: { kind: LayoutKind; count: number; theme?: Theme; className?: string }) {
  const g = useMemo(() => computeGeometry(kind, count, kind === 'strip' ? 20 : 24, theme?.decor.tilt ?? 0), [kind, count, theme])
  return (
    <svg viewBox={`0 0 ${g.width} ${g.height}`} className={className} aria-hidden>
      <rect width={g.width} height={g.height} fill={theme?.swatch.bg ?? '#fffdf8'} rx={g.width * 0.02} />
      {g.cards?.map((c, i) => <rect key={`c${i}`} x={c.x} y={c.y} width={c.w} height={c.h} fill="#fffdf8" transform={`rotate(${c.rotation ?? 0} ${c.x} ${c.y})`} />)}
      {g.photos.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={(theme?.frame.radius ?? 4) * (g.width / 600)}
          fill={theme ? theme.swatch.accent : '#d9d1c2'} opacity={theme ? 0.9 : 1}
          stroke={theme && theme.frame.width ? theme.frame.color : 'none'} strokeWidth={(theme?.frame.width ?? 0) * (g.width / 600)}
          transform={`rotate(${p.rotation ?? 0} ${p.x} ${p.y})`} />
      ))}
      <rect x={g.width * 0.3} y={g.footer.y + g.footer.h * 0.32} width={g.width * 0.4} height={Math.max(8, g.footer.h * 0.1)} rx={4} fill={theme?.swatch.fg ?? '#1c1a17'} opacity={0.7} />
    </svg>
  )
}
