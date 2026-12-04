import type { Block, Occurrence } from './types'

export const MIN = 60_000
export const DAY = 86_400_000

export const dayKey = (d: Date | number | string) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
export const today = () => dayKey(Date.now())
export const startOfDay = (d: Date | number) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
export const addDays = (d: Date | number, n: number) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
export const fmtTime = (t: number | string | Date) =>
  new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
export const ago = (t: string | number) => {
  const s = (Date.now() - new Date(t).getTime()) / 1000
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export const blockLength = (b: Block) => b.rounds * (b.focus_min + b.break_min) * MIN

/** Identity of one run of a block: the block plus the UTC day it runs on. It must not change when the block is
 *  edited (kind, length, minutes), or the people already inside end up in a different room from everyone else. */
export const runKey = (blockId: string, start: number) => `${blockId}_${new Date(start).toISOString().slice(0, 10)}`
/** Does an attendance row belong to this run? Tolerant of the start being nudged by an edit. */
export const sameRun = (a: { block_id: string; occ_start: string }, o: Occurrence) =>
  a.block_id === o.block.id && Math.abs(new Date(a.occ_start).getTime() - o.start) < 12 * 3600_000

/** Every run of a block that overlaps [from, to). */
export function occurrences(b: Block, from: number, to: number): Occurrence[] {
  const first = new Date(b.starts_at)
  const len = blockLength(b)
  const out: Occurrence[] = []
  const push = (start: number) => {
    if (start < to && start + len > from) out.push({ block: b, start, end: start + len, key: runKey(b.id, start) })
  }
  if (b.repeat === 'none') {
    push(first.getTime())
    return out
  }
  let d = startOfDay(Math.max(from - len, first.getTime()))
  for (let i = 0; i < 400 && d.getTime() < to; i++, d = addDays(d, 1)) {
    const run = new Date(d)
    run.setHours(first.getHours(), first.getMinutes(), 0, 0)
    if (run.getTime() < first.getTime()) continue
    const wd = run.getDay()
    if (b.repeat === 'weekdays' && (wd === 0 || wd === 6)) continue
    push(run.getTime())
  }
  return out
}

export type Phase = {
  phase: 'lobby' | 'focus' | 'break' | 'chat' | 'ended'
  round: number
  endsAt: number
  /** 0..1 progress through the current phase */
  pct: number
  micOpen: boolean
}

export function phaseAt(o: Occurrence, now: number): Phase {
  const b = o.block
  const f = b.focus_min * MIN
  const br = b.break_min * MIN
  if (now < o.start) return { phase: 'lobby', round: 0, endsAt: o.start, pct: 0, micOpen: true }
  if (now >= o.end) return { phase: 'ended', round: b.rounds, endsAt: o.end, pct: 1, micOpen: true }
  // A chat block is one open conversation: mics stay open, no focus rounds.
  if (b.kind === 'chat') return { phase: 'chat', round: 1, endsAt: o.end, pct: (now - o.start) / Math.max(1, o.end - o.start), micOpen: true }
  const off = now - o.start
  const round = Math.floor(off / (f + br))
  const within = off - round * (f + br)
  const roundStart = o.start + round * (f + br)
  if (within < f)
    return { phase: 'focus', round: round + 1, endsAt: roundStart + f, pct: within / f, micOpen: false }
  return { phase: 'break', round: round + 1, endsAt: roundStart + f + br, pct: (within - f) / (br || 1), micOpen: true }
}

/** Split a total length in minutes into focus/rounds that add up exactly (no breaks). */
export const splitLength = (mins: number) => {
  let rounds = Math.max(1, Math.ceil(mins / 240))
  while (rounds < 8 && mins % rounds !== 0) rounds++
  return { focus_min: Math.max(5, Math.round(mins / rounds)), break_min: 0, rounds }
}
