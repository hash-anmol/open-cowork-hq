import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignLeft, ArrowDownUp, CalendarDays, Flag, GripVertical, Check, ChevronDown, ChevronRight, CircleDot, Clock, Columns3, List, Plus, Search, Star, Target, Trash2, UserRound, X,
} from 'lucide-react'
import confetti from 'canvas-confetti'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { addDays, dayKey, today } from '../lib/time'
import { XP } from '../lib/game'
import { chime } from '../lib/audio'
import { Avatar, useToast } from '../ui'
import type { Profile, Task, TaskStatus } from '../lib/types'

/* ---------------- helpers ---------------- */

const DAYMS = 86_400_000
const dayDiff = (d: string) => Math.round((new Date(d + 'T12:00').getTime() - new Date(today() + 'T12:00').getTime()) / DAYMS)
const nextMonday = () => {
  const d = new Date()
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7))
  return dayKey(d)
}
export function dateLabel(day: string | null, time?: string | null) {
  if (!day) return null
  const n = dayDiff(day)
  const t = time ? ` ${new Date(`2026-01-01T${time}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''
  if (n === 0) return 'Today' + t
  if (n === 1) return 'Tomorrow' + t
  if (n === -1) return 'Yesterday' + t
  if (n < 0) return `${-n < 14 ? `${-n} days` : `${Math.round(-n / 7)} weeks`} ago` + t
  if (n < 7) return new Date(day + 'T12:00').toLocaleDateString([], { weekday: 'long' }) + t
  return new Date(day + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + t
}
export const PRIO: Record<number, { label: string; color: string }> = {
  1: { label: 'P1', color: '#e5484d' },
  2: { label: 'P2', color: '#f08a24' },
  3: { label: 'P3', color: '#4f7cff' },
}
const prio = (t: Task) => t.priority ?? 9
/** Finished on the current local day. done_at is stored in UTC, so compare days in local time, not its first ten characters. */
const doneToday = (t: Task) => !!t.done_at && dayKey(t.done_at) === today()
const byOrder = (a: Task, b: Task) => a.position - b.position
const sortTasks = (a: Task, b: Task) =>
  prio(a) - prio(b) ||
  Number(b.starred) - Number(a.starred) ||
  (a.day ?? '9999').localeCompare(b.day ?? '9999') ||
  (a.due_time ?? '99').localeCompare(b.due_time ?? '99') ||
  a.position - b.position

export function useTaskActions() {
  const { meId, act, profile } = useData()
  const setStatus = async (t: Task, status: TaskStatus) => {
    if (t.status === status) return
    await supabase.from('tasks').update({ status, done_at: status === 'done' ? new Date().toISOString() : null }).eq('id', t.id)
    if (status === 'done' && t.owner === meId) {
      chime('win')
      confetti({ particleCount: 60, spread: 70, origin: { y: 0.7 }, colors: ['#4f7cff', '#ff7a3d', '#22b07d', '#f5c542'] })
      await act('task', `closed “${t.title}”`, XP.task)
    }
  }
  const patch = (t: Task, p: Partial<Task>) => supabase.from('tasks').update(p).eq('id', t.id).then(({ error }) => error)
  const create = async (fields: { title: string; owner: string; day: string | null; due_time?: string | null; notes?: string | null; starred?: boolean; priority?: number | null; parent_id?: string | null; goal_id?: string | null }) => {
    const { data, error } = await supabase
      .from('tasks')
      .insert({ ...fields, created_by: meId, position: -Date.now() / 1000 })
      .select()
      .single()
    if (!error && fields.owner !== meId && !fields.parent_id) {
      const who = profile(fields.owner)?.name.split(' ')[0] ?? 'teammate'
      act('task', `gave ${who} a task: “${fields.title.slice(0, 60)}”`, 0)
    }
    return { data: data as Task | null, error }
  }
  return { setStatus, patch, create }
}

/* ---------------- row ---------------- */

export function TaskRow({ t, compact, depth = 0, onGrab, showOwner }: { t: Task; compact?: boolean; depth?: number; onGrab?: (e: React.PointerEvent, t: Task) => void; showOwner?: boolean }) {
  const { profile, goals, tasks, meId } = useData()
  const { setStatus, patch } = useTaskActions()
  const [open, setOpen] = useState(false)
  const goal = goals.find((g) => g.id === t.goal_id)
  const subs = tasks.filter((x) => x.parent_id === t.id).sort((a, b) => a.position - b.position)
  const label = dateLabel(t.day, t.due_time)
  const overdue = t.day && t.status !== 'done' && dayDiff(t.day) < 0
  const fromOther = t.created_by && t.created_by !== t.owner && t.owner === meId
  return (
    <>
      <div className={`gt-row ${t.status} ${depth ? 'sub' : ''} ${onGrab ? 'sortable' : ''}`} data-task={depth ? undefined : t.id} style={t.priority ? ({ ['--pc' as string]: PRIO[t.priority].color } as React.CSSProperties) : undefined}>
        {onGrab && (
          <span className="gt-grip" onPointerDown={(e) => onGrab(e, t)} title="Drag to reorder" aria-label="Drag to reorder">
            <GripVertical size={16} />
          </span>
        )}
        <button
          className={`gt-check ${t.status} ${t.priority ? 'prio' : ''}`}
          onClick={() => setStatus(t, t.status === 'done' ? 'todo' : 'done')}
          aria-label={t.status === 'done' ? 'Mark not done' : 'Mark done'}
          title={t.status === 'done' ? 'Mark not done' : 'Mark done'}
        >
          <Check size={14} strokeWidth={3.2} />
        </button>
        <button className="gt-body" onClick={() => setOpen(true)} title="Open task">
          <span className="gt-title">{t.title}</span>
          {t.notes && <span className="gt-notes">{t.notes}</span>}
          {(showOwner || label || t.priority || t.status === 'doing' || goal || subs.length > 0 || fromOther || (!compact && t.owner !== meId)) && (
            <span className="gt-chips">
              {showOwner && t.owner && (
                <span className="gt-chip who">
                  <Avatar p={profile(t.owner)} size={16} /> {t.owner === meId ? 'You' : profile(t.owner)?.name.split(' ')[0]}
                </span>
              )}
              {t.priority && (
                <span className="gt-chip prio" style={{ color: PRIO[t.priority].color, borderColor: PRIO[t.priority].color }}>
                  <Flag size={11} fill="currentColor" /> {PRIO[t.priority].label}
                </span>
              )}
              {t.status === 'doing' && (
                <span className="gt-chip doing">
                  <CircleDot size={12} /> In progress
                </span>
              )}
              {label && (
                <span className={`gt-chip ${overdue ? 'late' : ''}`}>
                  <Clock size={12} /> {label}
                </span>
              )}
              {subs.length > 0 && (
                <span className="gt-chip">
                  <Check size={12} /> {subs.filter((s) => s.status === 'done').length}/{subs.length}
                </span>
              )}
              {goal && (
                <span className="gt-chip goal">
                  <Target size={12} /> {goal.title}
                </span>
              )}
              {fromOther && <span className="gt-chip from">from {profile(t.created_by)?.name.split(' ')[0]}</span>}
            </span>
          )}
        </button>
        {!compact && !showOwner && t.owner !== meId && <Avatar p={profile(t.owner)} size={22} />}
        <button className={`gt-star ${t.starred ? 'on' : ''}`} onClick={() => patch(t, { starred: !t.starred })} aria-label={t.starred ? 'Unstar' : 'Star'}>
          <Star size={17} fill={t.starred ? 'currentColor' : 'none'} />
        </button>
      </div>
      {subs.filter((s) => s.status !== 'done' || t.status === 'done').map((s) => (
        <TaskRow key={s.id} t={s} compact={compact} depth={depth + 1} />
      ))}
      {open && <TaskEditor t={t} onClose={() => setOpen(false)} />}
    </>
  )
}

/* ---------------- add ---------------- */

export function AddTask({ owner, day, goalId, autoOpen }: { owner?: string; day?: string | null; goalId?: string; autoOpen?: boolean }) {
  const { meId, profiles } = useData()
  const { create } = useTaskActions()
  const toast = useToast()
  const [open, setOpen] = useState(!!autoOpen)
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [who, setWho] = useState(owner ?? meId)
  const [when, setWhen] = useState<string | null>(day === undefined ? today() : day)
  const [starred, setStarred] = useState(false)
  const [priority, setPriority] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => setWho(owner ?? meId), [owner, meId])

  const add = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const t = title.trim()
    if (!t) return
    setTitle('')
    setNotes('')
    setStarred(false)
    setPriority(null)
    const { error } = await create({ title: t, owner: who, day: when, notes: notes.trim() || null, starred, priority, goal_id: goalId ?? null })
    if (error) toast({ title: 'Could not add task', body: error.message, tone: 'warn' })
    else if (who !== meId) toast({ title: `Assigned to ${profiles.find((p) => p.id === who)?.name.split(' ')[0]}`, body: t, tone: 'xp' })
    input.current?.focus()
  }

  if (!open)
    return (
      <button className="gt-add" onClick={() => setOpen(true)}>
        <span className="gt-add-ic">
          <Plus size={16} strokeWidth={3} />
        </span>{' '}
        Add a task
      </button>
    )
  return (
    <form className="gt-new" onSubmit={add}>
      <div className="gt-new-top">
        <span className="gt-check ghost" />
        <div className="gt-new-fields">
          <input
            ref={input}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
            placeholder="Title"
            aria-label="Task title"
          />
          <input className="gt-new-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Details" aria-label="Task details" />
        </div>
        <button type="button" className={`gt-star ${starred ? 'on' : ''}`} onClick={() => setStarred(!starred)} aria-label="Star">
          <Star size={17} fill={starred ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="gt-new-opts">
        <DateChips value={when} onChange={setWhen} />
        <PrioChips value={priority} onChange={setPriority} />
        {profiles.length > 1 && (
          <div className="gt-assign">
            {profiles.map((p) => (
              <button type="button" key={p.id} className={`gt-person ${who === p.id ? 'on' : ''}`} onClick={() => setWho(p.id)} title={`Assign to ${p.name}`}>
                <Avatar p={p} size={20} /> {p.id === meId ? 'Me' : p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="row end">
        <button type="button" className="btn soft sm" onClick={() => setOpen(false)}>
          Done
        </button>
        <button className="btn primary sm" disabled={!title.trim()}>
          Add task
        </button>
      </div>
    </form>
  )
}

function PrioChips({ value, onChange }: { value: number | null; onChange: (p: number | null) => void }) {
  return (
    <div className="gt-dates" role="radiogroup" aria-label="Priority">
      {[1, 2, 3].map((p) => (
        <button
          type="button"
          key={p}
          role="radio"
          aria-checked={value === p}
          className={`gt-date gt-prio ${value === p ? 'on' : ''}`}
          style={{ ['--pc' as string]: PRIO[p].color } as React.CSSProperties}
          onClick={() => onChange(value === p ? null : p)}
          title={`Priority ${p}`}
        >
          <Flag size={12} fill={value === p ? 'currentColor' : 'none'} /> P{p}
        </button>
      ))}
      {value !== null && (
        <button type="button" className="gt-date" onClick={() => onChange(null)}>
          No priority
        </button>
      )}
    </div>
  )
}

function DateChips({ value, onChange }: { value: string | null; onChange: (d: string | null) => void }) {
  const t = today()
  const tm = dayKey(addDays(new Date(), 1))
  const nm = nextMonday()
  const custom = value && ![t, tm, nm].includes(value)
  return (
    <div className="gt-dates">
      {(
        [
          [t, 'Today'],
          [tm, 'Tomorrow'],
          [nm, 'Next week'],
          [null, 'No date'],
        ] as [string | null, string][]
      ).map(([d, l]) => (
        <button type="button" key={l} className={`gt-date ${value === d ? 'on' : ''}`} onClick={() => onChange(d)}>
          {l}
        </button>
      ))}
      <label className={`gt-date pick ${custom ? 'on' : ''}`}>
        <CalendarDays size={13} /> {custom ? dateLabel(value) : 'Pick'}
        <input
          type="date"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker()
            } catch {
              /* older browsers fall back to the built-in field */
            }
          }}
          aria-label="Pick a date"
        />
      </label>
    </div>
  )
}

/* ---------------- editor ---------------- */

export function TaskEditor({ t, onClose }: { t: Task; onClose: () => void }) {
  const { profiles, meId, goals, tasks, profile, removeLocal } = useData()
  const { patch, setStatus, create } = useTaskActions()
  const toast = useToast()
  const live = tasks.find((x) => x.id === t.id) ?? t
  const [title, setTitle] = useState(live.title)
  const [notes, setNotes] = useState(live.notes ?? '')
  const [sub, setSub] = useState('')
  const subs = tasks.filter((x) => x.parent_id === t.id).sort((a, b) => a.position - b.position)
  const parent = tasks.find((x) => x.id === live.parent_id)

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const save = (p: Partial<Task>) =>
    patch(live, p).then((err) => {
      if (err) toast({ title: 'Could not save', body: err.message, tone: 'warn' })
    })
  const saveText = () => {
    const tt = title.trim()
    if (tt && tt !== live.title) save({ title: tt })
    if ((notes.trim() || null) !== (live.notes ?? null)) save({ notes: notes.trim() || null })
  }
  const close = () => {
    saveText()
    onClose()
  }
  const reassign = (id: string) => {
    save({ owner: id })
    if (id !== meId) toast({ title: `Assigned to ${profile(id)?.name.split(' ')[0]}`, body: live.title, tone: 'xp' })
  }
  const addSub = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sub.trim()) return
    await create({ title: sub.trim(), owner: live.owner ?? meId, day: live.day, parent_id: live.id })
    setSub('')
  }

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside className="gt-sheet slide-in" role="dialog" aria-label="Edit task">
        <header className="gt-sheet-head">
          {parent ? <span className="muted small">Subtask of “{parent.title}”</span> : <span className="muted small">Task</span>}
          <div className="row">
            <button className={`gt-star ${live.starred ? 'on' : ''}`} onClick={() => save({ starred: !live.starred })} aria-label="Star">
              <Star size={18} fill={live.starred ? 'currentColor' : 'none'} />
            </button>
            <button
              className="icon-btn task-del"
              aria-label="Delete task"
              title="Delete task"
              onClick={async () => {
                if (subs.length && !window.confirm(`Delete this task and its ${subs.length} subtask${subs.length > 1 ? 's' : ''}?`)) return
                await supabase.from('tasks').delete().eq('id', live.id)
                onClose()
              }}
            >
              <Trash2 size={18} />
            </button>
            <button className="icon-btn" onClick={close} aria-label="Close">
              <X size={20} />
            </button>
          </div>
        </header>

        <textarea className="gt-sheet-title" rows={1} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveText} aria-label="Title" />
        <div className="gt-field">
          <AlignLeft size={18} />
          <textarea className="gt-sheet-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveText} placeholder="Add details, links, notes..." aria-label="Details" />
        </div>

        <div className="gt-field">
          <Flag size={18} />
          <PrioChips value={live.priority} onChange={(p) => save({ priority: p })} />
        </div>

        <div className="gt-field">
          <CircleDot size={18} />
          <div className="seg">
            {(['todo', 'doing', 'done'] as TaskStatus[]).map((s) => (
              <button key={s} className={`pill ${live.status === s ? 'on' : ''}`} onClick={() => setStatus(live, s)}>
                {s === 'todo' ? 'To do' : s === 'doing' ? 'In progress' : 'Done'}
              </button>
            ))}
          </div>
        </div>

        <div className="gt-field">
          <CalendarDays size={18} />
          <div className="gt-field-col">
            <DateChips value={live.day} onChange={(d) => save({ day: d, ...(d ? {} : { due_time: null }) })} />
            {live.day && (
              <label className="gt-time">
                <Clock size={14} /> Time
                <input type="time" value={live.due_time?.slice(0, 5) ?? ''} onChange={(e) => save({ due_time: e.target.value || null })} />
                {live.due_time && (
                  <button className="link" onClick={() => save({ due_time: null })}>
                    clear
                  </button>
                )}
              </label>
            )}
          </div>
        </div>

        <div className="gt-field">
          <UserRound size={18} />
          <div className="gt-assign">
            {profiles.map((p) => (
              <button key={p.id} className={`gt-person ${live.owner === p.id ? 'on' : ''}`} onClick={() => reassign(p.id)}>
                <Avatar p={p} size={22} /> {p.id === meId ? 'Me' : p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        {goals.filter((g) => !g.archived).length > 0 && (
          <div className="gt-field">
            <Target size={18} />
            <select value={live.goal_id ?? ''} onChange={(e) => save({ goal_id: e.target.value || null })} aria-label="Goal">
              <option value="">Not linked to a goal</option>
              {goals
                .filter((g) => !g.archived)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
            </select>
          </div>
        )}

        {!live.parent_id && (
          <div className="gt-subs">
            <h4>Subtasks</h4>
            {subs.map((s) => (
              <div key={s.id} className={`gt-sub ${s.status}`}>
                <button className={`gt-check ${s.status}`} onClick={() => setStatus(s, s.status === 'done' ? 'todo' : 'done')} aria-label="Toggle done">
                  <Check size={13} strokeWidth={3.2} />
                </button>
                <input defaultValue={s.title} onBlur={(e) => e.target.value.trim() && e.target.value !== s.title && patch(s, { title: e.target.value.trim() })} aria-label="Subtask" />
                <button className="icon-btn sm task-del" onClick={async () => {
                    const { error } = await supabase.from('tasks').delete().eq('id', s.id)
                    if (!error) removeLocal('tasks', s.id)
                  }} aria-label="Delete subtask">
                  <X size={14} />
                </button>
              </div>
            ))}
            <form onSubmit={addSub} className="gt-sub add">
              <Plus size={16} />
              <input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Add a subtask" aria-label="New subtask" />
            </form>
          </div>
        )}

        <p className="muted small gt-meta">
          Added by {live.created_by === meId ? 'you' : profile(live.created_by)?.name ?? 'someone'} · {new Date(live.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
          {live.done_at && ` · done ${new Date(live.done_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}`}
        </p>
      </aside>
    </div>
  )
}

/* ---------------- compact list (office, room) ---------------- */

export function TaskList({ owner, compact }: { owner: string; day?: string; compact?: boolean }) {
  const { tasks } = useData()
  const t0 = today()
  const list = tasks
    .filter((t) => !t.parent_id && t.owner === owner && (t.status !== 'done' ? t.day === null || t.day <= t0 : t.day === t0 || doneToday(t)))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || sortTasks(a, b))
  return (
    <div className="gt-list">
      {list.map((t) => (
        <TaskRow key={t.id} t={t} compact={compact} />
      ))}
      {list.length === 0 && <p className="muted small gt-empty">Nothing open. Add the next thing.</p>}
      <AddTask owner={owner} day={t0} />
    </div>
  )
}

/** Compact task lists for narrow panels (used inside the focus room). */
export function TasksPanel() {
  const { profiles, meId } = useData()
  const ordered = [...profiles].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0))
  return (
    <div className="panel-tasks">
      {ordered.map((p) => (
        <section key={p.id} className="panel-person">
          <h4>
            <Avatar p={p} size={22} /> {p.id === meId ? 'My tasks today' : `${p.name.split(' ')[0]}'s tasks today`}
          </h4>
          <TaskList owner={p.id} compact />
        </section>
      ))}
    </div>
  )
}

/* ---------------- main page: Google Tasks style lists + board ---------------- */

type Bucket = { id: string; label: string; items: Task[]; late?: boolean }
function bucketize(list: Task[]): Bucket[] {
  const t0 = today()
  const t1 = dayKey(addDays(new Date(), 1))
  const b: Bucket[] = [
    { id: 'late', label: 'Overdue', items: [], late: true },
    { id: 'today', label: 'Today', items: [] },
    { id: 'tomorrow', label: 'Tomorrow', items: [] },
    { id: 'later', label: 'Upcoming', items: [] },
    { id: 'none', label: 'No date', items: [] },
  ]
  for (const t of list) {
    const k = !t.day ? 'none' : t.day < t0 ? 'late' : t.day === t0 ? 'today' : t.day === t1 ? 'tomorrow' : 'later'
    b.find((x) => x.id === k)!.items.push(t)
  }
  b.forEach((x) => x.items.sort(sortTasks))
  return b.filter((x) => x.items.length)
}

type SortMode = 'order' | 'date' | 'prio'

function prioBuckets(list: Task[]): Bucket[] {
  const b: Bucket[] = [1, 2, 3].map((p) => ({ id: `p${p}`, label: `Priority ${p}`, items: list.filter((t) => t.priority === p) }))
  b.push({ id: 'pn', label: 'No priority', items: list.filter((t) => !t.priority) })
  b.forEach((x) => x.items.sort((m, n) => (m.day ?? '9999').localeCompare(n.day ?? '9999') || byOrder(m, n)))
  return b.filter((x) => x.items.length)
}

function ListCard({ title, who, list, owner, onlyStarred, sort }: { title: string; who?: Profile; list: Task[]; owner?: string; onlyStarred?: boolean; sort: SortMode }) {
  const [showDone, setShowDone] = useState(false)
  const { patch } = useTaskActions()
  const toast = useToast()
  const open = list.filter((t) => t.status !== 'done')
  const done = list.filter((t) => t.status === 'done').sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
  const doneNow = done.filter(doneToday)
  const doneEarlier = done.filter((t) => !doneToday(t))
  const buckets: Bucket[] =
    sort === 'order' ? [{ id: 'all', label: '', items: [...open].sort(byOrder) }].filter((x) => x.items.length) : sort === 'prio' ? prioBuckets(open) : bucketize(open)

  // Drag to reorder (My order view). Works with mouse, pen and touch via the grip handle.
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; y: number; over: string | null; after: boolean } | null>(null)
  const dragRef = useRef(drag)
  dragRef.current = drag
  const ordered = buckets[0]?.items ?? []
  const grab = (e: React.PointerEvent, t: Task) => {
    e.preventDefault()
    setDrag({ id: t.id, y: e.clientY, over: null, after: false })
  }
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-task]') ?? [])]
      let over: string | null = null
      let after = false
      for (const r of rows) {
        const rc = r.getBoundingClientRect()
        if (e.clientY < rc.top + rc.height / 2) {
          over = r.dataset.task!
          break
        }
        over = r.dataset.task!
        after = true
      }
      setDrag((d) => d && { ...d, y: e.clientY, over, after })
    }
    const up = async () => {
      const d = dragRef.current
      setDrag(null)
      if (!d?.over || d.over === d.id) return
      const rest = ordered.filter((t) => t.id !== d.id)
      let i = rest.findIndex((t) => t.id === d.over)
      if (i < 0) return
      if (d.after) i += 1
      const prev = rest[i - 1]?.position
      const next = rest[i]?.position
      const pos = prev === undefined ? (next ?? 0) - 1 : next === undefined ? prev + 1 : (prev + next) / 2
      const t = ordered.find((x) => x.id === d.id)
      if (t) {
        const err = await patch(t, { position: pos })
        if (err) toast({ title: 'Could not reorder', body: err.message, tone: 'warn' })
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    window.addEventListener('pointercancel', up, { once: true })
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [drag !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="gt-card">
      <header className="gt-card-head">
        {who ? <Avatar p={who} size={30} /> : <span className="gt-star on static"><Star size={18} fill="currentColor" /></span>}
        <h3>{title}</h3>
        <span className="count">{open.length}</span>
      </header>
      {!onlyStarred && <AddTask owner={owner} day={null} />}
      <div ref={box} className={drag ? 'gt-sorting' : ''}>
        {buckets.map((b) => (
          <div key={b.id} className="gt-bucket">
            {b.label && <h5 className={b.late ? 'late' : ''}>{b.label}</h5>}
            {b.items.map((t) => (
              <div
                key={t.id}
                className={`gt-slot ${drag?.id === t.id ? 'lifted' : ''} ${drag?.over === t.id && drag.id !== t.id ? (drag.after ? 'drop-after' : 'drop-before') : ''}`}
              >
                <TaskRow t={t} compact={!onlyStarred} onGrab={sort === 'order' ? grab : undefined} />
              </div>
            ))}
          </div>
        ))}
      </div>
      {open.length === 0 && <p className="muted small gt-empty">{onlyStarred ? 'Star tasks to pin them here.' : 'All clear. Add the next thing.'}</p>}
      {done.length > 0 && (
        <div className="gt-done">
          {doneNow.length > 0 && (
            <>
              <p className="gt-done-head">
                <Check size={14} /> Done today ({doneNow.length})
              </p>
              {doneNow.map((t) => <TaskRow key={t.id} t={t} compact={!onlyStarred} />)}
            </>
          )}
          {doneEarlier.length > 0 && (
            <>
              <button className="gt-done-toggle" onClick={() => setShowDone(!showDone)}>
                {showDone ? <ChevronDown size={16} /> : <ChevronRight size={16} />} {doneNow.length ? 'Earlier' : 'Completed'} ({doneEarlier.length})
              </button>
              {showDone && doneEarlier.slice(0, 50).map((t) => <TaskRow key={t.id} t={t} compact={!onlyStarred} />)}
            </>
          )}
        </div>
      )}
    </section>
  )
}

const COLS: { id: TaskStatus; label: string; hint: string }[] = [
  { id: 'todo', label: 'To do', hint: 'Everyone, P1 first' },
  { id: 'doing', label: 'In progress', hint: 'Max 2 each' },
  { id: 'done', label: 'Done', hint: 'Finished today' },
]

export default function Tasks() {
  const { tasks, profiles, meId } = useData()
  const { setStatus } = useTaskActions()
  const [mode, setMode] = useState<'lists' | 'board'>(() => (localStorage.getItem('hq-task-mode') as 'lists' | 'board') || 'lists')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortMode>(() => (localStorage.getItem('hq-task-sort') as SortMode) || 'order')
  useEffect(() => localStorage.setItem('hq-task-sort', sort), [sort])
  const [over, setOver] = useState<TaskStatus | null>(null)
  useEffect(() => localStorage.setItem('hq-task-mode', mode), [mode])

  const ordered = useMemo(() => [...profiles].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0)), [profiles, meId])
  const match = (t: Task) => !q || (t.title + ' ' + (t.notes ?? '')).toLowerCase().includes(q.toLowerCase())
  const top = tasks.filter((t) => !t.parent_id && match(t))
  const t0 = today()

  return (
    <div className="tasks-view">
      <div className="toolbar">
        <div className="seg">
          <button className={`pill ${mode === 'lists' ? 'on' : ''}`} onClick={() => setMode('lists')}>
            <List size={14} /> Lists
          </button>
          <button className={`pill ${mode === 'board' ? 'on' : ''}`} onClick={() => setMode('board')}>
            <Columns3 size={14} /> Today's board
          </button>
        </div>
        {mode === 'lists' && (
          <div className="seg gt-sort" role="radiogroup" aria-label="Sort tasks">
            <ArrowDownUp size={15} className="muted" />
            {([
              ['order', 'My order'],
              ['date', 'Date'],
              ['prio', 'Priority'],
            ] as [SortMode, string][]).map(([id, l]) => (
              <button key={id} role="radio" aria-checked={sort === id} className={`pill ${sort === id ? 'on' : ''}`} onClick={() => setSort(id)}>
                {l}
              </button>
            ))}
          </div>
        )}
        <label className="search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
        </label>
      </div>

      {mode === 'lists' ? (
        <div className="gt-board">
          {ordered.map((p) => (
            <ListCard key={p.id} who={p} owner={p.id} title={p.id === meId ? 'My tasks' : `${p.name.split(' ')[0]}'s tasks`} list={top.filter((t) => t.owner === p.id)} sort={sort} />
          ))}
          <ListCard title="Starred" list={top.filter((t) => t.starred)} onlyStarred sort={sort} />
        </div>
      ) : (
        <div className="kanban">
          {COLS.map((c) => {
            const list = top
              .filter((t) => t.status === c.id)
              .filter((t) => (c.id === 'done' ? doneToday(t) : true))
              .sort(sortTasks)
            return (
              <div
                key={c.id}
                className={`kcol ${c.id} ${over === c.id ? 'over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setOver(c.id)
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  setOver(null)
                  const t = tasks.find((x) => x.id === e.dataTransfer.getData('text/task'))
                  if (t) setStatus(t, c.id)
                }}
              >
                <header>
                  <b>{c.label}</b>
                  <span className="count">{list.length}</span>
                  <small>{c.hint}</small>
                </header>
                {list.map((t) => (
                  <div key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/task', t.id)} className="kdrag">
                    <TaskRow t={t} showOwner />
                  </div>
                ))}
                {list.length === 0 && <p className="muted small drop-hint">Drop tasks here</p>}
                {c.id === 'todo' && <AddTask day={t0} />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
