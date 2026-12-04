import type { Goal, GoalCheck } from './types'
import { addDays, dayKey, today } from './time'

/** XP for logging a habit day, and a bonus each time a period is completed that grows with the streak. */
export const HABIT_XP = { check: 10, perStreak: 5, maxStreakBonus: 8, milestone: 30 }

const dayNum = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, dd) / 86_400_000)
}
const dayStr = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10)
/** 0 = Sunday ... 6 = Saturday, for a yyyy-mm-dd day. */
const dow = (d: string) => new Date(dayNum(d) * 86_400_000).getUTCDay()

export type PeriodState = 'hit' | 'miss' | 'now' | 'partial'
export type Period = { idx: number; from: string; to: string; count: number; state: PeriodState }

export type HabitView = {
  every: number
  per: number
  /** the days of the week it is scheduled on (0 = Sunday), when the habit is by weekday */
  weekdays: number[] | null
  start: string
  /** the period that contains today, or on a rest day the last one that finished */
  cur: Period
  /** today is not one of the scheduled weekdays */
  restDay: boolean
  /** consecutive completed periods, counting the current one only once it is complete */
  streak: number
  best: number
  hits: number
  elapsed: number
  /** the last periods up to the current one, oldest first */
  history: Period[]
  /** days (yyyy-mm-dd) with at least one check */
  doneDays: Set<string>
  /** the period a day belongs to, or null when the day is not part of any (a rest day, or before the start) */
  periodOf: (day: string) => Period | null
  /** the next scheduled day after today (weekday habits) */
  nextDay: string | null
}

/** The people a goal belongs to, or null when it belongs to everyone (today's team and anyone who joins later). */
export const goalOwnerIds = (g: Goal): string[] | null => (g.owners && g.owners.length ? g.owners : g.owner ? [g.owner] : null)

export const habitStart = (g: Goal) => g.start_day ?? dayKey(g.created_at)
export const isWeekdayHabit = (g: Goal) => !!g.weekdays && g.weekdays.length > 0 && g.weekdays.length < 7

/** Everything the card needs to show a habit: periods, streaks, hit rate. Checks of a shared habit count from anyone. */
export function habitView(g: Goal, checks: GoalCheck[], todayKey = today(), keep = 12): HabitView {
  const weekdays = isWeekdayHabit(g) ? [...g.weekdays!].sort() : null
  const every = weekdays ? 1 : Math.max(1, g.every_days ?? 1)
  const per = weekdays ? 1 : Math.min(every, Math.max(1, g.per_period ?? 1))
  const who = goalOwnerIds(g)
  const mine = checks.filter((c) => c.goal_id === g.id && (!who || who.includes(c.user_id)))
  const doneDays = new Set(mine.map((c) => c.day))
  // A day you logged before the goal's start still counts: the habit starts at the earliest of the two.
  const first = [habitStart(g), ...doneDays].sort()[0]
  const s0 = dayNum(first)
  const t0 = dayNum(todayKey)

  // every period from the start up to today
  const spans: { from: number; to: number }[] = []
  if (weekdays) {
    for (let d = s0; d <= t0; d++) if (weekdays.includes(dow(dayStr(d)))) spans.push({ from: d, to: d })
  } else {
    for (let i = 0; s0 + i * every <= t0; i++) spans.push({ from: s0 + i * every, to: s0 + (i + 1) * every - 1 })
  }
  const dayNums = [...doneDays].map(dayNum)
  const countIn = (a: { from: number; to: number }) => dayNums.filter((n) => n >= a.from && n <= a.to).length
  const last = spans.length - 1
  const restDay = !!weekdays && !(last >= 0 && spans[last].to >= t0)
  const make = (i: number): Period => {
    const a = spans[i]
    const count = countIn(a)
    const live = a.to >= t0
    const state: PeriodState = count >= per ? 'hit' : live ? (count > 0 ? 'partial' : 'now') : 'miss'
    return { idx: i, from: dayStr(a.from), to: dayStr(a.to), count, state }
  }
  const all = spans.map((_, i) => make(i))
  const curIdx = Math.max(0, last)
  const cur: Period = all[curIdx] ?? { idx: 0, from: todayKey, to: todayKey, count: 0, state: 'now' }

  let best = 0
  let run = 0
  let hits = 0
  all.forEach((p, i) => {
    if (p.state === 'hit') {
      run++
      hits++
      best = Math.max(best, run)
    } else if (!(i === last && !restDay)) run = 0
  })
  let streak = 0
  let k = last
  if (k >= 0 && !restDay && all[k].state !== 'hit') k-- // today is still in progress
  while (k >= 0 && all[k].state === 'hit') {
    streak++
    k--
  }
  const finished = all.filter((p) => p.state === 'hit' || p.state === 'miss').length
  const periodOf = (day: string) => {
    const n = dayNum(day)
    const i = spans.findIndex((a) => n >= a.from && n <= a.to)
    return i === -1 ? null : all[i]
  }
  let nextDay: string | null = null
  if (weekdays) for (let d = t0 + 1; d <= t0 + 7; d++) if (weekdays.includes(dow(dayStr(d)))) { nextDay = dayStr(d); break }
  return { every, per, weekdays, start: first, cur, restDay, streak, best, hits, elapsed: Math.max(1, finished), history: all.slice(-keep), doneDays, periodOf, nextDay }
}

/** Days left in the current period, counting today (1 means it ends tonight). */
export const daysLeft = (cur: Period, todayKey = today()) => dayNum(cur.to) - dayNum(todayKey) + 1

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const dayName = (day: string) => WEEKDAY_NAMES[dow(day)]

export const cadenceLabel = (every: number, per: number, weekdays?: number[] | null) => {
  if (weekdays && weekdays.length > 0 && weekdays.length < 7) {
    const w = [...weekdays].sort()
    const key = w.join('')
    if (key === '12345') return 'Weekdays'
    if (key === '06') return 'Weekends'
    // Monday first reads better than Sunday first
    const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => w.includes(d))
    return order.map((d) => WEEKDAY_NAMES[d]).join(' · ')
  }
  if (every === 1) return 'Every day'
  if (per === 1) return every === 7 ? 'Once a week' : `Once every ${every} days`
  return `${per}× every ${every} days`
}

/** The last n days ending today, oldest first. */
export const lastDays = (n: number, todayKey = today()) => Array.from({ length: n }, (_, i) => dayKey(addDays(new Date(todayKey + 'T12:00'), i - (n - 1))))
