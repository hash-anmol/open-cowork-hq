import { useMemo, useState } from 'react'
import { Archive, ArchiveRestore, Check, Flame, Trophy, RotateCcw, Users, Minus, Pencil, Plus, Repeat, Target, Trash2, Flag } from 'lucide-react'
import confetti from 'canvas-confetti'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { XP } from '../lib/game'
import { chime } from '../lib/audio'
import { Avatar, COLORS, Empty, Modal, useToast } from '../ui'
import { TaskRow, AddTask } from './Tasks'
import { today, dayKey } from '../lib/time'
import { HABIT_XP, WEEKDAY_NAMES, goalOwnerIds, cadenceLabel, dayName, daysLeft, habitView, lastDays } from '../lib/habit'
import type { Goal, GoalCheck } from '../lib/types'

/** Whether a goal is satisfied right now: target reached, this period of a habit done, or the milestone finished. */
export const isHit = (g: Goal, checks: GoalCheck[]) => (g.kind === 'habit' ? habitView(g, checks).cur.state === 'hit' : g.progress >= g.target)

/** A one-off goal that has been reached: target met, or milestone ticked. Habits never finish, they keep going. */
export const isFinished = (g: Goal) => (g.kind ?? 'target') !== 'habit' && (g.kind === 'milestone' ? g.progress >= 1 : g.target > 0 && g.progress >= g.target)

/** Fireworks from both sides, a win chime. Used when a goal is finished. */
export function celebrate() {
  chime('win')
  const fire = (x: number, angle: number) => confetti({ particleCount: 110, spread: 75, angle, origin: { x, y: 0.75 }, startVelocity: 55, ticks: 220 })
  fire(0.1, 60)
  fire(0.9, 120)
  setTimeout(() => confetti({ particleCount: 220, spread: 140, origin: { y: 0.45 }, scalar: 1.1 }), 250)
}

/** Who a goal belongs to: an Everyone tag, or the faces of the people it was given to. */
function GoalOwners({ g }: { g: Goal }) {
  const { profile } = useData()
  const ids = goalOwnerIds(g)
  if (!ids) return <span className="tag goal-who" title="Everyone on the team, now and later"><Users size={12} /> Everyone</span>
  const show = ids.slice(0, 3)
  return (
    <span className="goal-owners" title={ids.map((i) => profile(i)?.name ?? '').filter(Boolean).join(', ')}>
      {show.map((i) => (
        <Avatar key={i} p={profile(i)} size={28} />
      ))}
      {ids.length > 3 && <em>+{ids.length - 3}</em>}
    </span>
  )
}

export default function Goals() {
  const { goals, goal_checks } = useData()
  const [adding, setAdding] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const all = goals.filter((g) => !g.archived).sort((a, b) => a.created_at.localeCompare(b.created_at))
  const finished = all.filter(isFinished).sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const active = all.filter((g) => !isFinished(g))
  const archived = goals.filter((g) => g.archived).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const done = active.filter((g) => isHit(g, goal_checks)).length
  return (
    <div className="goals">
      <div className="toolbar">
        <p className="muted">
          {active.length ? `${done} of ${active.length} on track right now. Link tasks to goals to see what moves them.` : 'Set the few outcomes that matter, or a habit you want to keep alive.'}
        </p>
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Plus size={18} /> New goal
        </button>
      </div>
      {active.length === 0 && finished.length === 0 ? (
        <Empty title="No shared goals yet" hint="A number to hit (2 new clients by Dec 31), a habit with a streak (1 reel every 2 days), or a single milestone.">
          <button className="btn primary" onClick={() => setAdding(true)}>
            <Target size={18} /> Set the first goal
          </button>
        </Empty>
      ) : (
        <>
          {active.length > 0 && (
            <div className="goal-grid">
              {active.map((g) => (
                <GoalCard key={g.id} g={g} />
              ))}
            </div>
          )}
          {active.length === 0 && <p className="muted center">Everything on the list is finished. Set the next one.</p>}
        </>
      )}
      {finished.length > 0 && (
        <section className="goal-finished" aria-label="Finished goals">
          <h3>
            <Trophy size={18} /> Finished ({finished.length})
          </h3>
          <div className="goal-grid">
            {finished.map((g) => (
              <GoalCard key={g.id} g={g} />
            ))}
          </div>
        </section>
      )}
      {archived.length > 0 && (
        <div className="goal-archived">
          <button className="gt-done-toggle" onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? '▾' : '▸'} Archived ({archived.length})
          </button>
          {showArchived && (
            <div className="goal-grid">
              {archived.map((g) => (
                <GoalCard key={g.id} g={g} />
              ))}
            </div>
          )}
        </div>
      )}
      {adding && <GoalModal onClose={() => setAdding(false)} />}
    </div>
  )
}

export function GoalCard({ g }: { g: Goal }) {
  const { tasks, goal_checks, upsertLocal, removeLocal } = useData()
  const toast = useToast()
  const [showTasks, setShowTasks] = useState(false)
  const [editing, setEditing] = useState(false)
  const c = COLORS[g.color ?? 'blue'] ?? COLORS.blue
  const kind = g.kind ?? 'target'
  const linked = tasks.filter((t) => t.goal_id === g.id)
  const hit = isHit(g, goal_checks)
  const fin = isFinished(g)

  // The request only goes out once it is awaited, and the card should change as soon as it succeeds.
  const archive = async () => {
    const { data, error } = await supabase.from('goals').update({ archived: !g.archived }).eq('id', g.id).select().single()
    if (error || !data) return toast({ title: g.archived ? 'Could not restore the goal' : 'Could not archive the goal', body: error?.message, tone: 'info' })
    upsertLocal('goals', data as Goal)
    toast({ title: g.archived ? 'Goal restored' : 'Goal archived', body: g.archived ? undefined : 'It lives under Archived at the bottom of Goals.', tone: 'info' })
  }
  const remove = async () => {
    if (!window.confirm(`Delete “${g.title}”${(g.kind ?? 'target') === 'habit' ? ' and its streak history' : ''}? This can't be undone.`)) return
    const { error } = await supabase.from('goals').delete().eq('id', g.id)
    if (error) return toast({ title: 'Could not delete the goal', body: error.message, tone: 'info' })
    removeLocal('goals', g.id)
  }

  return (
    <div className={`goal-card ${hit ? 'hit' : ''} ${fin ? 'finished' : ''} ${kind} ${g.archived ? 'archived' : ''}`} style={{ ['--g-bg' as string]: c.bg, ['--g-edge' as string]: c.edge, ['--g-ink' as string]: c.ink }}>
      {fin && (
        <div className="goal-ribbon">
          <Trophy size={14} /> Finished{g.completed_at ? ` · ${new Date(g.completed_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}
        </div>
      )}
      <div className="goal-top">
        <div className="goal-title">
          <b>{g.title}</b>
          {g.why && <p className="muted small">{g.why}</p>}
        </div>
        <GoalOwners g={g} />
      </div>
      {kind === 'habit' ? <HabitBody g={g} /> : kind === 'milestone' ? <MilestoneBody g={g} /> : <TargetBody g={g} />}
      <div className="row goal-foot">
        <button className="link grow" onClick={() => setShowTasks(!showTasks)}>
          {linked.length} linked task{linked.length === 1 ? '' : 's'} · {linked.filter((t) => t.status === 'done').length} done
        </button>
        <button className="icon-btn" aria-label="Edit goal" title="Edit" onClick={() => setEditing(true)}>
          <Pencil size={16} />
        </button>
        <button className="icon-btn" aria-label={g.archived ? 'Restore goal' : 'Archive goal'} title={g.archived ? 'Restore' : 'Archive'} onClick={archive}>
          {g.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
        </button>
        <button className="icon-btn" aria-label="Delete goal" title="Delete" onClick={remove}>
          <Trash2 size={16} />
        </button>
      </div>
      {showTasks && (
        <div className="task-list">
          {linked.map((t) => (
            <TaskRow key={t.id} t={t} />
          ))}
          <AddTask day={today()} goalId={g.id} />
        </div>
      )}
      {editing && <GoalModal goal={g} onClose={() => setEditing(false)} />}
    </div>
  )
}

const dueTag = (due: string | null) => {
  if (!due) return null
  const days = Math.ceil((new Date(due + 'T23:59').getTime() - Date.now()) / 86_400_000)
  return <span className={`due ${days < 3 ? 'soon' : ''}`}>{days >= 0 ? `${days}d left` : 'overdue'}</span>
}

/** A number to reach: move it up and down, optional date. */
function TargetBody({ g }: { g: Goal }) {
  const { act, upsertLocal } = useData()
  const toast = useToast()
  const pct = Math.min(1, g.progress / (g.target || 1))
  const step = g.target >= 20 ? Math.max(1, Math.round(g.target / 20)) : 1
  const fin = isFinished(g)
  const set = async (next: number) => {
    const { data, error } = await supabase.from('goals').update({ progress: next }).eq('id', g.id).select().single()
    if (error || !data) {
      toast({ title: 'Could not update the goal', body: error?.message, tone: 'info' })
      return false
    }
    upsertLocal('goals', data as Goal)
    return true
  }
  const bump = async (d: number) => {
    const next = Math.max(0, Math.min(g.target * 2, Number(g.progress) + d))
    const crossed = d > 0 && next >= g.target && g.progress < g.target
    if (!(await set(next))) return
    if (d > 0) await act('goal', `moved “${g.title}” to ${next}${g.unit === '%' ? '%' : ` ${g.unit ?? ''}`}`, XP.goal)
    if (crossed) await finishGoal(g, 50, toast, upsertLocal)
  }
  const reopen = async () => {
    if (!(await set(Math.max(0, Number(g.target) - step)))) return
    await reopenGoal(g, 50, toast, upsertLocal)
  }
  return (
    <>
      <div className="goal-num">
        <span className="big">{Number(g.progress)}</span>
        <span className="muted">
          / {Number(g.target)} {g.unit}
        </span>
        {dueTag(g.due)}
      </div>
      <div className="bar">
        <i style={{ width: `${pct * 100}%` }} />
      </div>
      {fin ? (
        <div className="row">
          <button className="btn soft sm" onClick={reopen}>
            <RotateCcw size={15} /> Reopen
          </button>
        </div>
      ) : (
        <div className="row">
          <button className="icon-btn boxed" onClick={() => bump(-step)} aria-label="Decrease">
            <Minus size={16} />
          </button>
          <button className="btn soft sm grow" onClick={() => bump(step)}>
            <Plus size={16} /> {step} {g.unit}
          </button>
        </div>
      )}
    </>
  )
}

type ToastFn = ReturnType<typeof useToast>
type Upsert = ReturnType<typeof useData>['upsertLocal']

/** Marks a goal finished on the server, which pays XP to every owner once, then celebrates. */
async function finishGoal(g: Goal, xp: number, toast: ToastFn, upsert: Upsert) {
  const { error } = await supabase.rpc('finish_goal', { p_goal: g.id, p_xp: xp, p_title: g.title })
  if (error) return toast({ title: 'Goal reached, but the finish was not recorded', body: error.message, tone: 'info' })
  const { data } = await supabase.from('goals').select('*').eq('id', g.id).single()
  if (data) upsert('goals', data as Goal)
  const ids = goalOwnerIds(g)
  celebrate()
  toast({ title: 'Goal finished!', body: `“${g.title}”. ${ids ? (ids.length > 1 ? 'Everyone on it' : 'You') : 'Everyone'} gets +${xp} XP.`, tone: 'xp' })
}
async function reopenGoal(g: Goal, xp: number, toast: ToastFn, upsert: Upsert) {
  const { error } = await supabase.rpc('reopen_goal', { p_goal: g.id, p_xp: xp, p_title: g.title })
  if (error) return toast({ title: 'Could not reopen the goal', body: error.message, tone: 'info' })
  const { data } = await supabase.from('goals').select('*').eq('id', g.id).single()
  if (data) upsert('goals', data as Goal)
}

/** One thing to finish. */
function MilestoneBody({ g }: { g: Goal }) {
  const { upsertLocal } = useData()
  const toast = useToast()
  const done = g.progress >= 1
  const toggle = async () => {
    const { data, error } = await supabase.from('goals').update({ progress: done ? 0 : 1 }).eq('id', g.id).select().single()
    if (error || !data) return toast({ title: 'Could not update the goal', body: error?.message, tone: 'info' })
    upsertLocal('goals', data as Goal)
    if (!done) await finishGoal(g, HABIT_XP.milestone, toast, upsertLocal)
    else await reopenGoal(g, HABIT_XP.milestone, toast, upsertLocal)
  }
  return (
    <>
      <div className="goal-num">
        <span className="mile-state">
          <Flag size={16} /> {done ? 'Done' : 'Not yet'}
        </span>
        {dueTag(g.due)}
      </div>
      <button className={`btn sm ${done ? 'soft' : 'primary'}`} onClick={toggle}>
        {done ? <RotateCcw size={15} /> : <Check size={16} />} {done ? 'Reopen' : `Mark done · +${HABIT_XP.milestone} XP`}
      </button>
    </>
  )
}

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/** A repeating habit: log the days you did it, keep the streak, earn XP. */
function HabitBody({ g }: { g: Goal }) {
  const { goal_checks, meId, act } = useData()
  const [busy, setBusy] = useState(false)
  const t0 = today()
  const v = useMemo(() => habitView(g, goal_checks, t0), [g, goal_checks, t0])
  const mine = goal_checks.filter((c) => c.goal_id === g.id && c.user_id === meId)
  const days = lastDays(7, t0)
  const canLog = (d: string) => d >= dayKey(new Date(t0 + 'T12:00').getTime() - 2 * 86_400_000) && d <= t0
  const todayDone = v.doneDays.has(t0)
  const left = daysLeft(v.cur, t0)
  const status = v.restDay
    ? `Rest day${v.nextDay ? ` · next ${dayName(v.nextDay)}` : ''}`
    : v.cur.state === 'hit'
      ? v.weekdays ? 'Done today' : 'This one is done'
      : v.per > 1
        ? `${v.cur.count}/${v.per} · ${left}d left`
        : v.weekdays || left <= 1
          ? 'Due today'
          : `${left}d left`

  const toggle = async (day: string) => {
    if (busy) return
    setBusy(true)
    try {
      const row = mine.find((c) => c.day === day)
      if (row) {
        const { error } = await supabase.from('goal_checks').delete().eq('id', row.id)
        if (!error && row.xp) await act('goal', `took back a log on “${g.title}”`, -row.xp)
        return
      }
      const before = v.periodOf(day)
      const after = habitView(g, [...goal_checks, { id: 'new', goal_id: g.id, user_id: meId, day, xp: 0, created_at: '' }], t0)
      const period = after.periodOf(day)
      // Only a day that belongs to a period (not a rest day) and does not overfill it earns XP.
      const counts = !!period && (before?.count ?? 0) < v.per
      const completes = counts && period?.state === 'hit' && before?.state !== 'hit'
      const bonus = completes ? HABIT_XP.perStreak * Math.min(after.streak, HABIT_XP.maxStreakBonus) : 0
      const xp = counts ? HABIT_XP.check + bonus : 0
      const { error } = await supabase.from('goal_checks').insert({ goal_id: g.id, user_id: meId, day, xp })
      if (error) return
      if (xp) await act('goal', `logged “${g.title}”${after.streak > 1 && completes ? ` · ${after.streak} in a row` : ''}`, xp)
      chime(completes ? 'win' : 'start')
      if (completes) confetti({ particleCount: 70 + Math.min(after.streak, 10) * 12, spread: 80, origin: { y: 0.7 } })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="habit-head">
        <div className="streak-num" title="Periods in a row where you hit the goal">
          <Flame size={26} className={v.streak ? 'lit' : ''} />
          <span className="big">{v.streak}</span>
          <span className="muted">{v.weekdays ? 'sessions in a row' : v.every === 1 ? 'days in a row' : v.every === 7 && v.per === 1 ? 'weeks in a row' : 'in a row'}</span>
        </div>
        <div className="habit-meta">
          <span className="tag cad">
            <Repeat size={12} /> {cadenceLabel(v.every, v.per, v.weekdays)}
          </span>
          <span className={`due ${v.cur.state === 'hit' && !v.restDay ? 'ok' : v.restDay ? '' : left <= 1 ? 'soon' : ''}`}>{status}</span>
        </div>
      </div>
      <div className="habit-dots" aria-label="Recent periods">
        {v.history.map((p) => (
          <i key={p.idx} className={p.state} title={`${p.from}${p.from === p.to ? '' : ` to ${p.to}`}: ${p.state === 'hit' ? 'done' : p.state === 'miss' ? 'missed' : 'in progress'}`} />
        ))}
      </div>
      {!v.restDay && v.cur.state !== 'hit' && (
        <p className="habit-next">
          {v.per > 1
            ? `${v.per - v.cur.count} more in ${left}d to ${v.streak ? 'extend' : 'start'} your streak`
            : `Log ${v.weekdays || left <= 1 ? 'today' : `within ${left}d`} to ${v.streak ? 'extend' : 'start'} your streak`}
        </p>
      )}
      <p className="muted small habit-stats">
        Best {v.best} · hit {v.hits} of {v.elapsed} so far{v.per > 1 ? ` · ${v.cur.count} of ${v.per} logged this period` : ''}
      </p>
      <button className={`btn sm grow ${todayDone ? 'soft' : 'primary'}`} onClick={() => toggle(t0)} disabled={busy}>
        <Check size={16} /> {todayDone ? 'Logged today. Tap to undo' : v.restDay ? 'Rest day · log an extra (no XP)' : v.cur.state === 'hit' ? 'Log today anyway (no XP)' : `Log today · +${HABIT_XP.check} XP`}
      </button>
      <div className="habit-days" role="group" aria-label="Last 7 days">
        {days.map((d) => {
          const done = v.doneDays.has(d)
          const mineDone = mine.some((c) => c.day === d)
          const sched = !!v.weekdays?.includes(new Date(d + 'T12:00').getDay())
          const startsPeriod = !v.weekdays && v.every > 1 && (Math.round(new Date(d + 'T12:00Z').getTime() / 86_400_000) - Math.round(new Date(v.start + 'T12:00Z').getTime() / 86_400_000)) % v.every === 0
          const can = canLog(d) && (!done || mineDone)
          return (
            <button
              key={d}
              className={`hd ${done ? 'done' : ''} ${d === t0 ? 'today' : ''} ${startsPeriod ? 'ps' : ''} ${sched ? 'sched' : v.weekdays ? 'rest' : ''}`}
              disabled={!can || busy}
              onClick={() => toggle(d)}
              aria-pressed={done}
              aria-label={`${d}${done ? ', done' : ''}`}
              title={can ? (done ? 'Tap to undo' : 'Tap to log this day') : 'Only the last 3 days can be changed'}
            >
              <small>{DOW[new Date(d + 'T12:00').getDay()]}</small>
              <span>{done ? <Check size={13} strokeWidth={3.4} /> : Number(d.slice(8))}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}

type Kind = 'target' | 'habit' | 'milestone'
const KINDS: { id: Kind; title: string; hint: string; icon: typeof Target }[] = [
  { id: 'target', title: 'Hit a number', hint: '2 clients, 30 DMs, 10 accounts', icon: Target },
  { id: 'habit', title: 'Build a habit', hint: '1 reel every 2 days. Streaks and XP.', icon: Repeat },
  { id: 'milestone', title: 'One milestone', hint: 'Ship the offer page', icon: Flag },
]
const DAY_PICKS: { label: string; days: number[] }[] = [
  { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  { label: 'Mon · Wed · Fri', days: [1, 3, 5] },
  { label: 'Tue · Thu', days: [2, 4] },
  { label: 'Weekends', days: [0, 6] },
]
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0]
const CADENCES = [
  { label: 'Every day', every: 1, per: 1 },
  { label: 'Every 2 days', every: 2, per: 1 },
  { label: '3× a week', every: 7, per: 3 },
  { label: 'Once a week', every: 7, per: 1 },
]

export function GoalModal({ onClose, goal }: { onClose: () => void; goal?: Goal }) {
  const { profiles, meId, act, upsertLocal } = useData()
  const editing = !!goal
  const [kind, setKind] = useState<Kind>(goal?.kind ?? 'target')
  const [title, setTitle] = useState(goal?.title ?? '')
  const [why, setWhy] = useState(goal?.why ?? '')
  const [target, setTarget] = useState(goal && (goal.kind ?? 'target') === 'target' ? Number(goal.target) : 10)
  const [progress, setProgress] = useState(goal ? Number(goal.progress) : 0)
  const [unit, setUnit] = useState(goal?.unit ?? '')
  const [owners, setOwners] = useState<string[]>(goal ? (goalOwnerIds(goal) ?? []) : [])
  const [due, setDue] = useState(goal?.due ?? '')
  const [every, setEvery] = useState(goal?.every_days ?? 2)
  const [per, setPer] = useState(goal?.per_period ?? 1)
  const [mode, setMode] = useState<'interval' | 'weekdays'>(goal?.weekdays?.length ? 'weekdays' : 'interval')
  const [days, setDays] = useState<number[]>(goal?.weekdays?.length ? goal.weekdays : [1, 3, 5])
  const [color, setColor] = useState(goal?.color ?? 'blue')
  const [err, setErr] = useState('')

  const pickKind = (k: Kind) => {
    setKind(k)
    // a habit is yours to keep unless you say otherwise
    if (k === 'habit' && owners.length === 0) setOwners([meId])
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    if (kind === 'habit' && mode === 'weekdays' && days.length === 0) return setErr('Pick at least one day of the week.')
    if (kind === 'habit' && mode === 'interval' && per > every) return setErr(`You can't do it ${per} times in ${every} day${every === 1 ? '' : 's'}.`)
    const base = { title: title.trim(), why: why.trim() || null, owner: owners.length === 1 ? owners[0] : null, owners: owners.length ? owners : null, color, created_by: meId, kind }
    const row =
      kind === 'habit'
        ? mode === 'weekdays' && days.length < 7
          ? { ...base, target: 1, unit: null, due: null, every_days: 1, per_period: 1, weekdays: [...days].sort(), start_day: today() }
          : mode === 'weekdays'
            ? { ...base, target: 1, unit: null, due: null, every_days: 1, per_period: 1, weekdays: null, start_day: today() }
            : { ...base, target: per, unit: null, due: null, every_days: every, per_period: per, weekdays: null, start_day: today() }
        : kind === 'milestone'
          ? { ...base, target: 1, unit: null, due: due || null }
          : { ...base, target, unit: unit.trim() || null, due: due || null }
    if (goal) {
      // Editing keeps the kind and the habit's start day, so streaks and history stay intact.
      const { kind: _k, start_day: _s, ...fields } = row as typeof row & { start_day?: string }
      void _k
      void _s
      const patch = kind === 'target' ? { ...fields, progress: Math.max(0, progress) } : fields
      const { data, error } = await supabase.from('goals').update(patch).eq('id', goal.id).select().single()
      if (error || !data) return setErr(error?.message ?? 'Could not save the goal.')
      upsertLocal('goals', data as Goal)
      return onClose()
    }
    const { data, error } = await supabase.from('goals').insert(row).select().single()
    if (error) return setErr(error.message)
    if (data) upsertLocal('goals', data as Goal)
    act('goal', `set a new ${kind === 'habit' ? 'habit' : 'goal'}: “${title.trim()}”`, XP.goal)
    onClose()
  }
  return (
    <Modal title={editing ? 'Edit goal' : 'New goal'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="gk-pick" role="radiogroup" aria-label="Type of goal">
          {KINDS.filter((k) => !editing || k.id === kind).map((k) => (
            <button type="button" key={k.id} role="radio" aria-checked={kind === k.id} className={`gk ${kind === k.id ? 'on' : ''}`} onClick={() => !editing && pickKind(k.id)}>
              <k.icon size={18} />
              <b>{k.title}</b>
              <small>{k.hint}</small>
            </button>
          ))}
        </div>
        <label>
          {kind === 'habit' ? 'What will you do?' : 'Goal'}
          <input
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === 'habit' ? 'Post an Instagram reel' : kind === 'milestone' ? 'Launch the new offer page' : 'Onboard 10 LinkedIn accounts'}
          />
        </label>
        <label>
          Why it matters (optional)
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Covers 3 months of runway" />
        </label>
        {kind === 'target' && (
          <div className="grid3">
            <label>
              How many
              <input type="number" min={1} value={target} onChange={(e) => setTarget(Number(e.target.value))} />
            </label>
            <label>
              Of what
              <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="clients" />
            </label>
            <label>
              Finish by (optional)
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          </div>
        )}
        {editing && kind === 'target' && (
          <label>
            Where it stands now
            <input type="number" min={0} value={progress} onChange={(e) => setProgress(Number(e.target.value))} />
          </label>
        )}
        {kind === 'milestone' && (
          <label>
            Finish by (optional)
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        )}
        {kind === 'habit' && (
          <div className="cadence">
            <span className="label">How often</span>
            <div className="seg full">
              <button type="button" className={`pill ${mode === 'interval' ? 'on' : ''}`} onClick={() => setMode('interval')}>
                Every few days
              </button>
              <button type="button" className={`pill ${mode === 'weekdays' ? 'on' : ''}`} onClick={() => setMode('weekdays')}>
                On certain weekdays
              </button>
            </div>
            {mode === 'interval' ? (
              <>
                <div className="seg">
                  {CADENCES.map((c) => (
                    <button type="button" key={c.label} className={`pill ${every === c.every && per === c.per ? 'on' : ''}`} onClick={() => { setEvery(c.every); setPer(c.per) }}>
                      {c.label}
                    </button>
                  ))}
                </div>
                <p className="cad-sentence">
                  Do it
                  <input type="number" min={1} max={20} value={per} onChange={(e) => setPer(Math.max(1, Number(e.target.value) || 1))} aria-label="Times per period" />
                  {per === 1 ? 'time' : 'times'} every
                  <input type="number" min={1} max={90} value={every} onChange={(e) => setEvery(Math.max(1, Number(e.target.value) || 1))} aria-label="Days in a period" />
                  {every === 1 ? 'day' : 'days'}
                </p>
              </>
            ) : (
              <>
                <div className="weekday-pick" role="group" aria-label="Days of the week">
                  {MON_FIRST.map((d) => (
                    <button
                      type="button"
                      key={d}
                      className={`wd ${days.includes(d) ? 'on' : ''}`}
                      aria-pressed={days.includes(d)}
                      aria-label={WEEKDAY_NAMES[d]}
                      onClick={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))}
                    >
                      {WEEKDAY_NAMES[d].slice(0, 3)}
                    </button>
                  ))}
                </div>
                <div className="seg">
                  {DAY_PICKS.map((p) => (
                    <button type="button" key={p.label} className="pill" onClick={() => setDays(p.days)}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="muted small">
              {mode === 'weekdays'
                ? `Each scheduled day you do it keeps the streak. Skip a scheduled day and it resets; other days are rest days. +${HABIT_XP.check} XP per log, plus a growing streak bonus.`
                : `Hit it in a period and your streak grows: +${HABIT_XP.check} XP per log, plus a bonus when you complete a period that grows with the streak. Miss a period and it resets.`}
            </p>
          </div>
        )}
        <div>
          <span className="label">Whose is it</span>
          <div className="seg owner-pick" role="group" aria-label="Whose goal">
            <button type="button" className={`pill ${owners.length === 0 ? 'on' : ''}`} aria-pressed={owners.length === 0} onClick={() => setOwners([])}>
              <Users size={14} /> Everyone
            </button>
            {profiles.map((p) => (
              <button
                type="button"
                key={p.id}
                className={`pill ${owners.includes(p.id) ? 'on' : ''}`}
                aria-pressed={owners.includes(p.id)}
                onClick={() => setOwners((cur) => (cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]))}
              >
                {p.name.split(' ')[0]}
              </button>
            ))}
          </div>
          <p className="muted small">
            {owners.length === 0
              ? `Belongs to the whole team, including people who join later.${kind === 'habit' ? ' Anyone logging counts.' : ''}`
              : owners.length === 1
                ? `Just ${owners[0] === meId ? 'yours' : `${profiles.find((x) => x.id === owners[0])?.name.split(' ')[0] ?? 'theirs'}’s`}.`
                : `Shared by ${owners.length} people.${kind === 'habit' ? ' Any of them logging counts.' : ''}`}
            {kind !== 'habit' && ' When it is finished, everyone it belongs to earns the XP.'}
          </p>
        </div>
        <div className="swatches">
          {Object.entries(COLORS).map(([k, c]) => (
            <button type="button" key={k} aria-label={c.label} className={`swatch ${color === k ? 'on' : ''}`} style={{ background: c.bg, borderColor: c.edge }} onClick={() => setColor(k)} />
          ))}
        </div>
        {err && <p className="error">{err}</p>}
        <div className="row end">
          <button type="button" className="btn soft" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary">{editing ? 'Save changes' : kind === 'habit' ? 'Start the habit' : 'Set goal'}</button>
        </div>
      </form>
    </Modal>
  )
}
