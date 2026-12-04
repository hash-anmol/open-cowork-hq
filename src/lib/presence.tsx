import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { freshChannel, supabase } from './supabase'
import type { View } from './types'
import type { RoomStatus } from './roomstatus'

export type Status = 'online' | 'focus' | 'break' | 'away'

export type PresenceState = {
  user_id: string
  status: Status
  view: View | 'room'
  /** occurrence key of the block they are in */
  room?: string | null
  roomTitle?: string | null
  pledge?: string | null
  endsAt?: number | null
  camera?: boolean
  typing?: boolean
  board?: string | null
  /** a status set from inside the room: break, on a call, or anything custom */
  rstatus?: RoomStatus | null
  /** what the YPT-style timer is running on, if anything */
  timing?: string | null
  at: number
}

export type Ping = { kind: 'wave' | 'highfive' | 'knock' | 'cheer' | 'coffee' | 'nudge' | 'ack'; from: string; to: string | null; note?: string }

type Ctx = {
  peers: Record<string, PresenceState>
  online: (id: string) => boolean
  setPresence: (patch: Partial<PresenceState>) => void
  ping: (p: Omit<Ping, 'from'>) => void
  onPing: (fn: (p: Ping) => void) => () => void
  /** my own presence as last set, to read what I am doing right now */
  self: () => PresenceState
}
const PresenceCtx = createContext<Ctx | null>(null)
export const usePresence = () => {
  const c = useContext(PresenceCtx)
  if (!c) throw new Error('usePresence outside provider')
  return c
}

export function PresenceProvider({ meId, children }: { meId: string; children: ReactNode }) {
  const [peers, setPeers] = useState<Record<string, PresenceState>>({})
  const chRef = useRef<RealtimeChannel | null>(null)
  const mine = useRef<PresenceState>({ user_id: meId, status: 'online', view: 'office', at: Date.now() })
  const listeners = useRef(new Set<(p: Ping) => void>())
  const timer = useRef<number | undefined>(undefined)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      chRef.current?.track({ ...mine.current, at: Date.now() })
    }, 120)
  }, [])

  useEffect(() => {
    let dead = false
    let c: RealtimeChannel | null = null
    const connect = async () => {
      const ch = await freshChannel('hq-floor', { config: { presence: { key: meId }, broadcast: { self: false } } })
      if (dead) return void supabase.removeChannel(ch)
      c = ch
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState<PresenceState>()
        const next: Record<string, PresenceState> = {}
        for (const [id, metas] of Object.entries(state)) {
          const latest = [...metas].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]
          if (latest) next[id] = latest
        }
        setPeers(next)
      })
      ch.on('broadcast', { event: 'ping' }, ({ payload }) => {
        const p = payload as Ping
        // Confirm delivery so the sender knows the nudge landed.
        if (p.kind !== 'ack' && p.to === meId) ch.send({ type: 'broadcast', event: 'ping', payload: { kind: 'ack', to: p.from, from: meId, note: p.kind } })
        listeners.current.forEach((fn) => fn(p))
      })
      ch.subscribe((s) => {
        if (s === 'SUBSCRIBED') ch.track({ ...mine.current, at: Date.now() })
        if ((s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') && !dead) setTimeout(() => !dead && reconnect(), 3000)
      })
      chRef.current = ch
    }
    const reconnect = () => {
      if (c) supabase.removeChannel(c)
      c = null
      chRef.current = null
      connect()
    }
    connect()

    // Coming back from sleep or another tab: make sure we are really on the floor again.
    const wake = () => {
      if (document.hidden) {
        if (mine.current.status !== 'focus' && mine.current.status !== 'break') {
          mine.current.status = 'away'
          flush()
        }
        return
      }
      if (mine.current.status === 'away') mine.current.status = 'online'
      if (!supabase.realtime.isConnected() || c?.state !== 'joined') reconnect()
      else flush()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    // Re-announce every 45s and stamp last_seen, so "offline" is never stale.
    const stamp = () => {
      if (c?.state === 'joined') c.track({ ...mine.current, at: Date.now() })
      else if (!dead) reconnect()
      supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', meId).then(() => {})
    }
    stamp()
    const t = setInterval(stamp, 45_000)
    return () => {
      dead = true
      clearInterval(t)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
      if (c) supabase.removeChannel(c)
    }
  }, [meId, flush])

  const setPresence = useCallback(
    (patch: Partial<PresenceState>) => {
      mine.current = { ...mine.current, ...patch }
      flush()
    },
    [flush],
  )
  const ping = useCallback(
    (p: Omit<Ping, 'from'>) => {
      chRef.current?.send({ type: 'broadcast', event: 'ping', payload: { ...p, from: meId } })
    },
    [meId],
  )
  const onPing = useCallback((fn: (p: Ping) => void) => {
    listeners.current.add(fn)
    return () => {
      listeners.current.delete(fn)
    }
  }, [])
  const online = useCallback((id: string) => !!peers[id], [peers])

  const self = useCallback(() => mine.current, [])
  const value = useMemo(() => ({ peers, online, setPresence, ping, onPing, self }), [peers, online, setPresence, ping, onPing, self])
  return <PresenceCtx.Provider value={value}>{children}</PresenceCtx.Provider>
}
