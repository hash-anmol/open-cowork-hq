import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BellRing, Coffee, DoorOpen, Hand, Pause, PartyPopper, Timer, Users } from 'lucide-react'
import { useData } from '../lib/data'
import { offState, whenLabel } from '../lib/offtime'
import { usePresence, type Ping } from '../lib/presence'
import { fmtHMS, labelColor, todayMs, useTimer } from '../lib/track'
import { useNow, useToast } from '../ui'
import type { Profile } from '../lib/types'

/** A menu that floats over everything, stays inside the window and closes on outside click. */
export function Floating({ anchor, onClose, children, width = 280 }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      if (!anchor) return
      const r = anchor.getBoundingClientRect()
      const h = ref.current?.offsetHeight ?? 320
      const vw = window.innerWidth
      const vh = window.innerHeight
      const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), vw - width - 8)
      const below = vh - r.bottom - 12
      const above = r.top - 12
      const up = below < Math.min(h, 320) && above > below
      const maxH = Math.max(160, (up ? above : below) - 8)
      setPos({ left, top: up ? Math.max(8, r.top - 8 - Math.min(h, maxH)) : r.bottom + 8, maxH })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchor, width])
  useEffect(() => {
    const out = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor?.contains(t)) return
      onClose()
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', out)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', out)
      document.removeEventListener('keydown', esc)
    }
  }, [anchor, onClose])
  return createPortal(
    <div ref={ref} className="floating pop" style={{ width, top: pos?.top ?? -9999, left: pos?.left ?? -9999, maxHeight: pos?.maxH }}>
      {children}
    </div>,
    document.body,
  )
}

/** Today's tracked time, in the top bar. Read-only: the clock runs only while you are in a live block, not on a break status. */
export function TimerPill() {
  const now = useNow(1000)
  const { sessions, meId } = useData()
  const { running } = useTimer()
  const total = todayMs(sessions, meId, now)
  const cur = running?.label
  return (
    <div
      className={`timer-pill ${running ? 'on' : ''}`}
      style={{ ['--lc' as string]: labelColor(cur ?? 'Deep work') }}
      title={running ? 'Counting: you are in a live block' : 'Time counts only while you are in a live block and not on a break'}
    >
      <span className="timer-go" aria-hidden>
        {running ? <Timer size={20} /> : <Pause size={20} fill="currentColor" />}
      </span>
      <div className="timer-read">
        <span className="timer-clock">{fmtHMS(total)}</span>
        <span className="timer-label">
          <i /> {running ? cur : 'Join a block to count'}
        </span>
      </div>
    </div>
  )
}

const NUDGES = ['Timer is off. Back at it?', 'Join me for a block?', 'How is it going over there?', 'You have got this. Keep going', 'Quick sync when you can?']

/** Everything you can send a teammate: nudges plus waves, high fives, coffee, knock. */
export function NudgeMenu({ p, onClose, anchor }: { p: Profile; onClose: () => void; anchor: HTMLElement | null }) {
  const { ping, online } = usePresence()
  const toast = useToast()
  const send = (kind: Ping['kind'], note?: string) => {
    ping({ kind, to: p.id, note })
    toast({ title: `Sent to ${p.name.split(' ')[0]}`, body: online(p.id) ? 'You will see a tick when it lands.' : `${p.name.split(' ')[0]} looks offline, so it may not arrive until the app is open.`, tone: 'ping' })
    onClose()
  }
  const first = p.name.split(' ')[0]
  return (
    <Floating anchor={anchor} onClose={onClose} width={300}>
      <p className="label-pop-h">Nudge {first}</p>
      {(() => {
        const o = offState(p, Date.now())
        return o.active ? (
          <p className="off-warn">
            {first} is in off time until {whenLabel(o.endsAt!, Date.now())}
            {o.note ? `: “${o.note}”` : ''}. Maybe let it wait.
          </p>
        ) : null
      })()}
      {NUDGES.map((n) => (
        <button key={n} className="label-opt" role="menuitem" onClick={() => send('nudge', n)}>
          <BellRing size={15} /> {n}
        </button>
      ))}
      <div className="nudge-row">
        <button className="btn soft sm" onClick={() => send('wave')}>
          <Hand size={15} /> Wave
        </button>
        <button className="btn soft sm" onClick={() => send('highfive')}>
          <PartyPopper size={15} /> High five
        </button>
        <button className="btn soft sm" onClick={() => send('coffee')}>
          <Coffee size={15} /> Coffee?
        </button>
        <button className="btn soft sm" onClick={() => send('knock', 'Got a minute?')}>
          <DoorOpen size={15} /> Knock
        </button>
      </div>
    </Floating>
  )
}

export function NudgeButton({ p, className = 'btn primary sm nudge-btn', label = 'Nudge' }: { p: Profile; className?: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <span className="nudge-wrap">
      <button ref={btn} className={className} onClick={() => setOpen(!open)} aria-haspopup="menu">
        <BellRing size={16} /> {label}
      </button>
      {open && <NudgeMenu anchor={btn.current} p={p} onClose={() => setOpen(false)} />}
    </span>
  )
}

export function NoTeammate() {
  return (
    <span className="muted small no-mate">
      <Users size={14} /> Nudges unlock when your co-founder joins
    </span>
  )
}
