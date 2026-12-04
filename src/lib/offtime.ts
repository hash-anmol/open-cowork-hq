import type { Profile } from './types'

/** Off time: a window that repeats on chosen days. It may cross midnight (22:00 to 07:00). Times are in the owner's time zone. */
export type OffCfg = { on: boolean; start: string; end: string; days: number[]; note: string; remind: number[]; tz: string; buffer: number }

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
export const REMIND_CHOICES = [60, 45, 30, 20, 15, 10, 5, 2]
export const MAX_REMINDERS = 3
export const BUFFER_CHOICES = [0, 10, 15, 20, 30]
export const NOTE_IDEAS = ['Only available on WhatsApp calls', 'Offline. Back in the morning', 'Family time', 'Resting, will reply tomorrow']

export const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export const cfgOf = (p?: Profile | null): OffCfg => ({
  on: !!p?.off_on,
  start: p?.off_start || '22:00',
  end: p?.off_end || '07:00',
  days: p?.off_days && p.off_days.length ? p.off_days : ALL_DAYS,
  note: p?.off_note ?? '',
  remind: p?.off_remind ?? [30, 15, 5],
  tz: p?.off_tz || browserTz(),
  buffer: p?.off_buffer ?? 20,
})

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}
const dayNum = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, dd) / 86_400_000)
}
const dowOf = (n: number) => new Date(n * 86_400_000).getUTCDay()

const fmtCache = new Map<string, Intl.DateTimeFormat>()
/** Wall-clock day and minute-of-day in a time zone, as a single minute count (days since 1970 * 1440 + minute). */
export function wallMinutes(ts: number, tz: string) {
  let f = fmtCache.get(tz)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    } catch {
      f = new Intl.DateTimeFormat('en-CA', { hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    }
    fmtCache.set(tz, f)
  }
  const get: Record<string, string> = {}
  for (const part of f.formatToParts(ts)) get[part.type] = part.value
  return dayNum(`${get.year}-${get.month}-${get.day}`) * 1440 + Number(get.hour) * 60 + Number(get.minute)
}

export type OffState = {
  /** they have set an off time */
  on: boolean
  /** inside the window right now */
  active: boolean
  /** when the current window began (ms), if active */
  startedAt: number | null
  /** when the current window ends (ms), if active */
  endsAt: number | null
  /** when the next window starts (ms), if not active */
  nextStart: number | null
  note: string
  /** in the wind-down buffer: the minutes before off time set aside for planning tomorrow */
  inBuffer: boolean
  buffer: number
}

/** Is this person in their off time at ts, and when does it end or next begin? */
export function offState(p: Profile | null | undefined, ts: number): OffState {
  const cfg = cfgOf(p)
  const none: OffState = { on: false, active: false, startedAt: null, endsAt: null, nextStart: null, note: cfg.note, inBuffer: false, buffer: cfg.buffer }
  if (!cfg.on || mins(cfg.start) === mins(cfg.end)) return none
  const zn = wallMinutes(ts, cfg.tz)
  const today = Math.floor(zn / 1440)
  const S = mins(cfg.start)
  const E = mins(cfg.end)
  // whole minutes, so the answer does not flicker at the second boundary
  const floor = ts - (ts % 60_000)
  let next: number | null = null
  for (let n = today - 1; n <= today + 8; n++) {
    if (!cfg.days.includes(dowOf(n))) continue
    const a = n * 1440 + S
    const b = (E > S ? n : n + 1) * 1440 + E
    if (zn >= a && zn < b) return { on: true, active: true, startedAt: floor + (a - zn) * 60_000, endsAt: floor + (b - zn) * 60_000, nextStart: null, note: cfg.note, inBuffer: false, buffer: cfg.buffer }
    if (a > zn && (next === null || a < next)) next = a
  }
  const nextStart = next === null ? null : floor + (next - zn) * 60_000
  return { on: true, active: false, startedAt: null, endsAt: null, nextStart, note: cfg.note, inBuffer: nextStart !== null && cfg.buffer > 0 && ts >= nextStart - cfg.buffer * 60_000, buffer: cfg.buffer }
}

/** Off-time windows (ms) of a person that overlap [from, to], for shading the calendar. */
export function offWindows(p: Profile | null | undefined, from: number, to: number) {
  const cfg = cfgOf(p)
  if (!cfg.on || mins(cfg.start) === mins(cfg.end)) return []
  const out: { a: number; b: number }[] = []
  const zFrom = wallMinutes(from, cfg.tz)
  const zTo = wallMinutes(to, cfg.tz)
  const S = mins(cfg.start)
  const E = mins(cfg.end)
  const floor = from - (from % 60_000)
  for (let n = Math.floor(zFrom / 1440) - 1; n <= Math.floor(zTo / 1440); n++) {
    if (!cfg.days.includes(dowOf(n))) continue
    const a = n * 1440 + S
    const b = (E > S ? n : n + 1) * 1440 + E
    if (b <= zFrom || a >= zTo) continue
    out.push({ a: floor + (a - zFrom) * 60_000, b: floor + (b - zFrom) * 60_000 })
  }
  return out
}

/** The reminder offsets that are due now for the next window, oldest first. Key is stable per window and offset. */
export function dueReminders(p: Profile | null | undefined, ts: number) {
  const st = offState(p, ts)
  const cfg = cfgOf(p)
  if (!st.on || st.active || st.nextStart === null) return { start: null as number | null, due: [] as { key: string; off: number }[] }
  const due = [...cfg.remind]
    .sort((a, b) => b - a)
    .filter((off) => ts >= st.nextStart! - off * 60_000)
    .map((off) => ({ key: `${st.nextStart}:${off}`, off }))
  return { start: st.nextStart, due }
}

const clock = (hhmm: string) => new Date(2026, 0, 1, Math.floor(mins(hhmm) / 60), mins(hhmm) % 60).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const fmtOff = clock

/** "9:00 AM", or "tomorrow 9:00 AM" / "Wed 9:00 AM" when it is not today, in the viewer's own time zone. */
export function whenLabel(ts: number, now: number) {
  const t = new Date(ts)
  const n = new Date(now)
  const time = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const dayDiff = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / 86_400_000)
  if (dayDiff === 0) return time
  if (dayDiff === 1) return `tomorrow ${time}`
  return `${t.toLocaleDateString([], { weekday: 'short' })} ${time}`
}

export const minutesLabel = (m: number) => (m >= 60 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} min`)
