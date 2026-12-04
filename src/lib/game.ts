import type { Activity, Attendance, Task, WorkSession } from './types'
import { addDays, dayKey } from './time'

export const XP = { join: 10, blockDone: 30, blockPartly: 15, task: 5, idea: 2, goal: 3, onTime: 5 }

const TITLES = ['Intern', 'Builder', 'Operator', 'Hustler', 'Shipper', 'Closer', 'Founder mode', 'Legend']

export function level(xp: number) {
  const lvl = Math.floor(Math.sqrt(xp / 40)) + 1
  const floor = 40 * (lvl - 1) ** 2
  const ceil = 40 * lvl ** 2
  return { lvl, title: TITLES[Math.min(lvl - 1, TITLES.length - 1)], pct: (xp - floor) / (ceil - floor), toNext: ceil - xp }
}

export const xpOf = (activity: Activity[], uid: string) =>
  activity.filter((a) => a.user_id === uid).reduce((s, a) => s + a.xp, 0)

/** Minutes of tracked time on a day that counts as having worked it. */
const DAY_MIN = 10

/**
 * Days (local) a person worked: they logged a block as done or partly, or tracked at least ten minutes inside a block.
 * Joining and leaving without logging used to count for nothing, which is why streaks sat at zero.
 */
export const workedDays = (att: Attendance[], uid: string, sessions: WorkSession[] = []) => {
  const days = new Set(att.filter((a) => a.user_id === uid && a.result && a.result !== 'not').map((a) => dayKey(a.occ_start)))
  const ms: Record<string, number> = {}
  for (const s of sessions) {
    if (s.user_id !== uid) continue
    const end = new Date(s.ended_at ?? s.last_seen).getTime()
    const k = dayKey(s.started_at)
    ms[k] = (ms[k] ?? 0) + Math.max(0, end - new Date(s.started_at).getTime())
  }
  for (const [k, v] of Object.entries(ms)) if (v >= DAY_MIN * 60_000) days.add(k)
  return days
}

export function streak(days: Set<string>) {
  let n = 0
  let d = new Date()
  if (!days.has(dayKey(d))) d = addDays(d, -1) // today still counts as "in progress"
  while (days.has(dayKey(d))) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/**
 * Days in a row everyone who is actually using the app worked. Accounts with no work in the last 30 days
 * (a stray sign-up, someone who left) are left out so they can't hold the streak at zero.
 */
export function teamStreak(att: Attendance[], ids: string[], sessions: WorkSession[] = []) {
  const sets = ids.map((id) => workedDays(att, id, sessions))
  const cutoff = dayKey(addDays(new Date(), -30))
  const active = sets.filter((d) => [...d].some((k) => k >= cutoff))
  if (active.length < 2) return streak(active[0] ?? new Set<string>())
  const both = new Set([...active[0]].filter((d) => active.every((x) => x.has(d))))
  return streak(both)
}

export function focusMinutes(att: Attendance[], uid: string, blockLen: (blockId: string) => number, day?: string) {
  return att
    .filter((a) => a.user_id === uid && a.result && a.result !== 'not' && (!day || dayKey(a.occ_start) === day))
    .reduce((s, a) => s + blockLen(a.block_id), 0)
}

export type Badge = { id: string; name: string; desc: string; got: boolean }

export function badges(uid: string, att: Attendance[], tasks: Task[], activity: Activity[]): Badge[] {
  const mine = att.filter((a) => a.user_id === uid && a.result && a.result !== 'not')
  const done = tasks.filter((t) => t.owner === uid && t.status === 'done').length
  const early = mine.some((a) => new Date(a.occ_start).getHours() < 10)
  const late = mine.some((a) => new Date(a.occ_start).getHours() >= 22)
  const s = streak(workedDays(att, uid))
  const ideas = activity.filter((a) => a.user_id === uid && a.kind === 'idea').length
  return [
    { id: 'first', name: 'First block', desc: 'Finish one work block', got: mine.length >= 1 },
    { id: 'five', name: 'In the zone', desc: 'Finish 5 work blocks', got: mine.length >= 5 },
    { id: 'twenty', name: 'Deep worker', desc: 'Finish 20 work blocks', got: mine.length >= 20 },
    { id: 'streak3', name: 'On fire', desc: '3-day streak', got: s >= 3 },
    { id: 'streak7', name: 'Unstoppable', desc: '7-day streak', got: s >= 7 },
    { id: 'early', name: 'Early bird', desc: 'Block that starts before 10 AM', got: early },
    { id: 'night', name: 'Night owl', desc: 'Block that starts after 10 PM', got: late },
    { id: 'tasks10', name: 'Closer', desc: 'Close 10 tasks', got: done >= 10 },
    { id: 'ideas5', name: 'Idea machine', desc: 'Drop 5 ideas', got: ideas >= 5 },
  ]
}
