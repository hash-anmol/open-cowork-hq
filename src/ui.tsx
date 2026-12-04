import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Profile } from './lib/types'
import type { Status } from './lib/presence'

export const COLORS: Record<string, { bg: string; edge: string; ink: string; label: string }> = {
  yellow: { bg: 'var(--c-yellow-bg)', edge: 'var(--c-yellow-edge)', ink: 'var(--c-yellow-ink)', label: 'Sun' },
  pink: { bg: 'var(--c-pink-bg)', edge: 'var(--c-pink-edge)', ink: 'var(--c-pink-ink)', label: 'Rose' },
  lavender: { bg: 'var(--c-lavender-bg)', edge: 'var(--c-lavender-edge)', ink: 'var(--c-lavender-ink)', label: 'Lilac' },
  mint: { bg: 'var(--c-mint-bg)', edge: 'var(--c-mint-edge)', ink: 'var(--c-mint-ink)', label: 'Mint' },
  green: { bg: 'var(--c-green-bg)', edge: 'var(--c-green-edge)', ink: 'var(--c-green-ink)', label: 'Leaf' },
  blue: { bg: 'var(--c-blue-bg)', edge: 'var(--c-blue-edge)', ink: 'var(--c-blue-ink)', label: 'Sky' },
  orange: { bg: 'var(--c-orange-bg)', edge: 'var(--c-orange-edge)', ink: 'var(--c-orange-ink)', label: 'Ember' },
}
export const blockColor = (c: string | null | undefined) => COLORS[c ?? 'yellow'] ?? COLORS.yellow

export const STATUS: Record<Status | 'offline', { label: string; color: string }> = {
  focus: { label: 'Focusing', color: '#22b07d' },
  break: { label: 'On break', color: '#22b07d' },
  online: { label: 'In the office', color: '#22b07d' },
  away: { label: 'Away', color: '#b8b2a7' },
  offline: { label: 'Offline', color: '#cfc9be' },
}

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export function Avatar({ p, size = 36, status, ring }: { p?: Profile; size?: number; status?: Status | 'offline'; ring?: boolean }) {
  const color = p?.color ?? '#b8b2a7'
  return (
    <span
      className={`avatar ${status === 'focus' ? 'pulse' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.4, background: color, boxShadow: ring ? `0 0 0 3px var(--surface), 0 0 0 5px ${color}` : undefined }}
      title={p?.name}
    >
      {initials(p?.name ?? '?')}
      {status && <i className={`dot ${status === 'away' || status === 'offline' ? '' : 'on'}`} style={{ background: STATUS[status].color }} />}
    </span>
  )
}

export function AvatarStack({ people, size = 26, max = 4 }: { people: (Profile | undefined)[]; size?: number; max?: number }) {
  const shown = people.filter(Boolean).slice(0, max)
  const extra = people.length - shown.length
  return (
    <span className="stack">
      {shown.map((p) => (
        <Avatar key={p!.id} p={p} size={size} />
      ))}
      {extra > 0 && <span className="stack-more">+{extra}</span>}
    </span>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal pop ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      <b>{title}</b>
      {hint && <p>{hint}</p>}
      {children}
    </div>
  )
}

export function Ring({ pct, size = 220, stroke = 14, color = '#ff7a3d', children }: { pct: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, Math.max(0, pct)))}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }}
        />
      </svg>
      <div className="ring-in">{children}</div>
    </div>
  )
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/* ---------- toasts ---------- */
type Toast = { id: number; title: string; body?: string; tone?: 'xp' | 'ping' | 'info' | 'warn'; who?: Profile }
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function Toasts({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([])
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random()
    setList((l) => [...l.slice(-3), { ...t, id }])
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 4800)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast pop ${t.tone ?? 'info'}`}>
            {t.who && <Avatar p={t.who} size={32} />}
            <div>
              <b>{t.title}</b>
              {t.body && <p>{t.body}</p>}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export function notify(title: string, body?: string) {
  try {
    if (document.hasFocus()) return
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: '/icon-192.png' })
  } catch {
    /* notifications unsupported */
  }
}
