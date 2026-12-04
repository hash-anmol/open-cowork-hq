import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { supabase } from './supabase'
import { useData } from './data'
import { usePresence } from './presence'
import { DAY, startOfDay } from './time'
import type { WorkSession } from './types'

/** A running session whose device stopped checking in this long ago is treated as stopped. */
export const STALE_MS = 150_000
const BEAT_MS = 30_000

export const LABELS: { name: string; color: string }[] = [
  { name: 'Deep work', color: '#4f7cff' },
  { name: 'Sales & outreach', color: '#ff7a3d' },
  { name: 'Content', color: '#ff4f8b' },
  { name: 'Building product', color: '#8b6cf0' },
  { name: 'Calls & meetings', color: '#22b07d' },
  { name: 'Planning', color: '#f5a623' },
  { name: 'Admin', color: '#8b8577' },
  { name: 'Learning', color: '#14a3b8' },
]
const extra = ['#e5484d', '#0e9f6e', '#c2410c', '#5b34c9', '#0b6b52', '#b45309']
export const labelColor = (name: string) => {
  const hit = LABELS.find((l) => l.name.toLowerCase() === name.toLowerCase())
  if (hit) return hit.color
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return extra[h % extra.length]
}

/** When a session effectively ended: its end, or for a running one now, or its last heartbeat if the device went quiet. */
export function endOf(s: WorkSession, now: number) {
  if (s.ended_at) return new Date(s.ended_at).getTime()
  const seen = new Date(s.last_seen).getTime()
  return now - seen > STALE_MS ? seen + BEAT_MS : now
}
export const isLive = (s: WorkSession, now: number) => !s.ended_at && now - new Date(s.last_seen).getTime() <= STALE_MS

/** Milliseconds a person worked inside [from, to), splitting sessions that cross the edges. */
export function workedMs(sessions: WorkSession[], uid: string, from: number, to: number, now: number, label?: string) {
  let ms = 0
  for (const s of sessions) {
    if (s.user_id !== uid || (label && s.label !== label)) continue
    const a = Math.max(new Date(s.started_at).getTime(), from)
    const b = Math.min(endOf(s, now), to)
    if (b > a) ms += b - a
  }
  return ms
}
export const dayRange = (d: Date | number) => {
  const s = startOfDay(d).getTime()
  return [s, s + DAY] as const
}
export const todayMs = (sessions: WorkSession[], uid: string, now: number) => workedMs(sessions, uid, ...dayRange(now), now)

export const fmtHM = (ms: number) => {
  const m = Math.floor(ms / 60_000)
  const h = Math.floor(m / 60)
  return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}
export const fmtHMS = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

/** Sessions of one person that touch a time window, in order, clipped to the window. */
export function segments(sessions: WorkSession[], uid: string, from: number, to: number, now: number) {
  return sessions
    .filter((s) => s.user_id === uid)
    .map((s) => ({ s, a: Math.max(new Date(s.started_at).getTime(), from), b: Math.min(endOf(s, now), to) }))
    .filter((x) => x.b > x.a)
}

type Ctx = {
  running: WorkSession | null
  start: (label: string, opts?: { source?: 'manual' | 'block'; blockKey?: string }) => Promise<void>
  pause: (onlySource?: 'manual' | 'block') => Promise<void>
}
const TimerCtx = createContext<Ctx | null>(null)
export const useTimer = () => {
  const c = useContext(TimerCtx)
  if (!c) throw new Error('useTimer outside provider')
  return c
}

export function TimerProvider({ inRoom, children }: { inRoom: boolean; children: ReactNode }) {
  const { sessions, meId } = useData()
  const { setPresence } = usePresence()
  const running = useMemo(() => sessions.find((s) => s.user_id === meId && !s.ended_at) ?? null, [sessions, meId])
  const runRef = useRef(running)
  runRef.current = running
  const busy = useRef(false)

  const close = useCallback(async (s: WorkSession, at: number) => {
    // A stretch under 20 seconds is a mis-tap or a quick in-and-out, not work: drop it.
    if (at - new Date(s.started_at).getTime() < 20_000) {
      await supabase.from('sessions').delete().eq('id', s.id)
      return
    }
    const end = new Date(Math.max(at, new Date(s.started_at).getTime())).toISOString()
    await supabase.from('sessions').update({ ended_at: end, last_seen: end }).eq('id', s.id)
  }, [])

  const pause = useCallback(
    async (onlySource?: 'manual' | 'block') => {
      const s = runRef.current
      if (!s || (onlySource && s.source !== onlySource)) return
      await close(s, Date.now())
    },
    [close],
  )

  const start = useCallback(
    async (label: string, opts?: { source?: 'manual' | 'block'; blockKey?: string }) => {
      if (busy.current) return
      busy.current = true
      try {
        const s = runRef.current
        if (s) await close(s, Date.now())
        const now = new Date().toISOString()
        await supabase.from('sessions').insert({
          user_id: meId,
          label: label.trim() || 'Deep work',
          source: opts?.source ?? 'manual',
          block_key: opts?.blockKey ?? null,
          started_at: now,
          last_seen: now,
        })
      } finally {
        busy.current = false
      }
    },
    [close, meId],
  )

  // A session left running on a device that went to sleep or closed is ended where it last checked in.
  const checkedStale = useRef(false)
  useEffect(() => {
    if (checkedStale.current) return
    const s = running
    if (!s) return
    checkedStale.current = true
    const seen = new Date(s.last_seen).getTime()
    if (Date.now() - seen > STALE_MS) close(s, seen + BEAT_MS)
  }, [running, close])

  // Heartbeat so the team (and the stale check) knows the timer is really running. Only the device that is
  // inside the room beats: another signed-in device (a phone, a tablet) must never keep or kill this session.
  useEffect(() => {
    if (!running || !inRoom) return
    const beat = () => {
      const s = runRef.current
      if (s) supabase.from('sessions').update({ last_seen: new Date().toISOString() }).eq('id', s.id).then(() => {})
    }
    beat()
    const t = setInterval(beat, BEAT_MS)
    return () => clearInterval(t)
  }, [running?.id, inRoom]) // eslint-disable-line react-hooks/exhaustive-deps

  // Time only counts from inside a live block (the room starts and stops it). A session left running by a device that
  // died (an old stopwatch session, a tab that closed) is ended where it last checked in. Only a STALE session is
  // closed: one with a fresh heartbeat belongs to the device in the room, which may be a different one than this.
  useEffect(() => {
    if (inRoom) return
    const sweep = () => {
      const s = runRef.current
      if (!s) return
      const seen = new Date(s.last_seen).getTime()
      if (Date.now() - seen > STALE_MS) close(s, Math.min(Date.now(), seen + BEAT_MS))
    }
    sweep()
    const t = setInterval(sweep, 30_000)
    return () => clearInterval(t)
  }, [running?.id, inRoom, close]) // eslint-disable-line react-hooks/exhaustive-deps

  // Show who is where on the floor. Inside a block the room owns the status; a stopwatch no longer makes you "focusing".
  useEffect(() => {
    if (inRoom) {
      setPresence({ timing: running?.label ?? null })
      return
    }
    setPresence({ status: document.hidden ? 'away' : 'online', timing: null })
  }, [running?.id, running?.label, inRoom, setPresence]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => ({ running, start, pause }), [running, start, pause])
  return <TimerCtx.Provider value={value}>{children}</TimerCtx.Provider>
}
