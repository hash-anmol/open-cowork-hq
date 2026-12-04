import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Activity, Attendance, Block, BoardMeta, Goal, GoalCheck, Idea, Message, Profile, Task, WorkSession } from './types'
import { DAY } from './time'

type Tables = {
  profiles: Profile[]
  blocks: Block[]
  attendance: Attendance[]
  goals: Goal[]
  goal_checks: GoalCheck[]
  tasks: Task[]
  ideas: Idea[]
  messages: Message[]
  boards: BoardMeta[]
  activity: Activity[]
  sessions: WorkSession[]
}
type Name = keyof Tables

const EMPTY: Tables = {
  profiles: [], blocks: [], attendance: [], goals: [], goal_checks: [], tasks: [],
  ideas: [], messages: [], boards: [], activity: [], sessions: [],
}

type Ctx = Tables & {
  me: Profile | null
  meId: string
  loading: boolean
  profile: (id: string | null | undefined) => Profile | undefined
  /** Log something to the shared feed and award XP. */
  act: (kind: string, body: string, xp?: number) => Promise<void>
  /** Show a row you just wrote right away instead of waiting for the realtime echo (which can be late or missed). */
  upsertLocal: <N extends Name>(name: N, row: Tables[N][number]) => void
  removeLocal: (name: Name, id: string) => void
}

const DataCtx = createContext<Ctx | null>(null)
export const useData = () => {
  const c = useContext(DataCtx)
  if (!c) throw new Error('useData outside provider')
  return c
}

const sortFns: Partial<Record<Name, (a: any, b: any) => number>> = {
  messages: (a, b) => a.created_at.localeCompare(b.created_at),
  activity: (a, b) => b.created_at.localeCompare(a.created_at),
  boards: (a, b) => b.updated_at.localeCompare(a.updated_at),
  sessions: (a, b) => a.started_at.localeCompare(b.started_at),
}
const caps: Partial<Record<Name, number>> = { messages: 400, activity: 400 }

export function DataProvider({ session, children }: { session: Session; children: ReactNode }) {
  const [t, setT] = useState<Tables>(EMPTY)
  const [loading, setLoading] = useState(true)
  const meId = session.user.id
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    let live = true
    const since = new Date(Date.now() - 21 * DAY).toISOString()
    const sinceDay = since.slice(0, 10)
    Promise.all([
      supabase.from('profiles').select('*'),
      supabase.from('blocks').select('*'),
      supabase.from('attendance').select('*').gte('occ_start', since),
      supabase.from('goals').select('*'),
      supabase.from('tasks').select('*').or(`day.gte.${sinceDay},status.neq.done,done_at.gte.${since}`),
      supabase.from('ideas').select('*'),
      supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('boards').select('id,name,updated_by,updated_at,created_at'),
      supabase.from('activity').select('*').order('created_at', { ascending: false }).limit(400),
      supabase.from('sessions').select('*').or(`started_at.gte.${new Date(Date.now() - 42 * DAY).toISOString()},ended_at.is.null`).order('started_at'),
      supabase.from('goal_checks').select('*').gte('day', new Date(Date.now() - 400 * DAY).toISOString().slice(0, 10)),
    ]).then((r) => {
      if (!live) return
      const [profiles, blocks, attendance, goals, tasks, ideas, messages, boards, activity, sessions, goal_checks] = r.map((x) => (x.data ?? []) as any[])
      setT({
        profiles, blocks, attendance, goals, tasks, ideas, boards, activity, sessions, goal_checks,
        messages: [...messages].reverse(),
      })
      setLoading(false)
    })

    const ch = supabase.channel('db-changes')
    ;(Object.keys(EMPTY) as Name[]).forEach((name) => {
      ch.on('postgres_changes', { event: '*', schema: 'public', table: name }, (p: any) => {
        setT((prev) => {
          let rows = prev[name] as any[]
          if (p.eventType === 'DELETE') rows = rows.filter((r) => r.id !== p.old.id)
          else {
            const row = { ...p.new }
            if (name === 'boards') delete row.scene
            const i = rows.findIndex((r) => r.id === row.id)
            rows = i === -1 ? [...rows, row] : rows.map((r, j) => (j === i ? row : r))
          }
          const sort = sortFns[name]
          if (sort) rows = [...rows].sort(sort)
          const cap = caps[name]
          if (cap && rows.length > cap) rows = name === 'messages' ? rows.slice(-cap) : rows.slice(0, cap)
          return { ...prev, [name]: rows }
        })
      })
    })
    ch.subscribe()
    return () => {
      live = false
      supabase.removeChannel(ch)
    }
  }, [meId])

  const profile = useCallback((id: string | null | undefined) => tRef.current.profiles.find((p) => p.id === id), [])
  const act = useCallback(
    async (kind: string, body: string, xp = 0) => {
      await supabase.from('activity').insert({ user_id: meId, kind, body, xp })
    },
    [meId],
  )

  const upsertLocal = useCallback(<N extends Name>(name: N, row: Tables[N][number]) => {
    setT((prev) => {
      const rows = prev[name] as any[]
      const i = rows.findIndex((r) => r.id === (row as any).id)
      return { ...prev, [name]: i === -1 ? [...rows, row] : rows.map((r, j) => (j === i ? row : r)) }
    })
  }, [])
  const removeLocal = useCallback((name: Name, id: string) => {
    setT((prev) => ({ ...prev, [name]: (prev[name] as any[]).filter((r) => r.id !== id) }))
  }, [])

  const value = useMemo<Ctx>(
    () => ({ ...t, loading, meId, me: t.profiles.find((p) => p.id === meId) ?? null, profile, act, upsertLocal, removeLocal }),
    [t, loading, meId, profile, act, upsertLocal, removeLocal],
  )
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>
}
