import { useEffect, useMemo, useRef, useState } from 'react'
import { BellRing, Moon, NotebookPen, Sunrise } from 'lucide-react'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { supabase } from '../lib/supabase'
import { addDays, dayKey, phaseAt, today } from '../lib/time'
import { chime } from '../lib/audio'
import {
  ALL_DAYS, BUFFER_CHOICES, MAX_REMINDERS, NOTE_IDEAS, REMIND_CHOICES, browserTz, cfgOf, dueReminders, fmtOff, minutesLabel, offState, whenLabel,
} from '../lib/offtime'
import { Modal, notify, useNow, useToast } from '../ui'
import { AddTask, TaskRow, useTaskActions } from './Tasks'
import type { Occurrence, Profile } from '../lib/types'

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0]
const FIRED = 'hq-off-fired'

const loadFired = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(FIRED) ?? '[]'))
  } catch {
    return new Set<string>()
  }
}
const saveFired = (s: Set<string>) => {
  try {
    localStorage.setItem(FIRED, JSON.stringify([...s].slice(-80)))
  } catch {
    /* ignore */
  }
}

export const daysLabel = (days: number[]) => {
  const k = [...days].sort().join('')
  if (days.length === 7) return 'every day'
  if (k === '12345') return 'weekdays'
  if (k === '06') return 'weekends'
  return MON_FIRST.filter((d) => days.includes(d)).map((d) => DAY_NAMES[d]).join(' · ')
}

/** "9:00 PM to 7:00 AM, every day" */
export const offSummary = (p: Profile | null | undefined) => {
  const c = cfgOf(p)
  return `${fmtOff(c.start)} to ${fmtOff(c.end)}, ${daysLabel(c.days)}`
}

/** A person's off time as a pill on their desk, with their own note. */
export function OffChip({ p, now }: { p: Profile; now: number }) {
  const st = offState(p, now)
  if (!st.active) return null
  return (
    <span className="off-chip" title={st.note || 'In their off time'}>
      <Moon size={12} /> <b>Off time</b> <small>back {whenLabel(st.endsAt!, now)}</small>
    </span>
  )
}

/* ---------------------------------------------------------------- editor */

export function OffTimeModal({ onClose }: { onClose: () => void }) {
  const { me, upsertLocal } = useData()
  const now = useNow(15_000)
  const cfg = cfgOf(me)
  const live = offState(me, now)
  const locked = live.active
  const [on, setOn] = useState(cfg.on)
  const [start, setStart] = useState(me?.off_start || '21:00')
  const [end, setEnd] = useState(me?.off_end || '07:00')
  const [days, setDays] = useState<number[]>(cfg.days)
  const [note, setNote] = useState(cfg.note)
  const [remind, setRemind] = useState<number[]>(cfg.remind)
  const [buffer, setBuffer] = useState(cfg.buffer)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied')

  const overnight = end <= start
  const preview = useMemo(() => {
    const sorted = [...remind].sort((a, b) => b - a)
    const [h, m] = start.split(':').map(Number)
    const at = (off: number) => {
      const t = h * 60 + m - off
      const x = ((t % 1440) + 1440) % 1440
      return fmtOff(`${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`)
    }
    return {
      reminders: sorted.map(at).join(', '),
      plan: buffer > 0 ? at(buffer) : null,
    }
  }, [remind, start, buffer])

  const toggleRemind = (m: number) =>
    setRemind((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : cur.length >= MAX_REMINDERS ? cur : [...cur, m]))

  const save = async () => {
    if (!me || locked) return
    if (on && start === end) return setErr('Start and end can’t be the same time.')
    if (on && days.length === 0) return setErr('Pick at least one day.')
    setBusy(true)
    setErr('')
    const { data, error } = await supabase
      .from('profiles')
      .update({ off_on: on, off_start: start, off_end: end, off_days: [...days].sort(), off_note: note.trim() || null, off_remind: [...remind].sort((a, b) => b - a), off_buffer: buffer, off_tz: browserTz() })
      .eq('id', me.id)
      .select()
      .single()
    setBusy(false)
    if (error || !data) return setErr(error?.message ?? 'Could not save.')
    upsertLocal('profiles', data as Profile)
    onClose()
  }

  return (
    <Modal title="Off time" onClose={onClose}>
      <div className="form off-form">
        <p className="muted">
          Protect the hours you stop. In your off time you can’t join work blocks, your co-founder sees that you’re off (and your note), and you get a few
          heads-ups before it starts.
        </p>
        {locked && (
          <div className="off-lock" role="status">
            <Moon size={16} /> You’re in your off time until <b>{whenLabel(live.endsAt!, now)}</b>. It can’t be changed until it ends. That’s the point.
          </div>
        )}
        <label className="off-switch">
          <input type="checkbox" checked={on} disabled={locked} onChange={(e) => setOn(e.target.checked)} />
          <span>Protect my off time</span>
        </label>
        <fieldset disabled={locked || !on} className="off-fields">
          <div className="grid2">
            <label>
              Off time starts
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
            </label>
            <label>
              Back at
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </label>
          </div>
          <p className="muted small off-prev">
            {fmtOff(start)} to {fmtOff(end)}
            {overnight ? ' the next morning' : ''}
          </p>
          <div>
            <span className="label">On these days</span>
            <div className="weekday-pick" role="group" aria-label="Days off time starts">
              {MON_FIRST.map((d) => (
                <button type="button" key={d} className={`wd ${days.includes(d) ? 'on' : ''}`} aria-pressed={days.includes(d)} onClick={() => setDays((c) => (c.includes(d) ? c.filter((x) => x !== d) : [...c, d]))}>
                  {DAY_NAMES[d]}
                </button>
              ))}
            </div>
            <div className="seg">
              <button type="button" className="pill" onClick={() => setDays(ALL_DAYS)}>Every day</button>
              <button type="button" className="pill" onClick={() => setDays([1, 2, 3, 4, 5])}>Weekdays</button>
              <button type="button" className="pill" onClick={() => setDays([0, 6])}>Weekends</button>
            </div>
          </div>
          <label>
            Note your co-founder sees
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder="Only available on WhatsApp calls" />
          </label>
          <div className="seg">
            {NOTE_IDEAS.map((n) => (
              <button type="button" key={n} className="pill" onClick={() => setNote(n)}>
                {n}
              </button>
            ))}
          </div>
          <div>
            <span className="label">Wind-down time to plan tomorrow</span>
            <div className="seg">
              {BUFFER_CHOICES.map((b) => (
                <button type="button" key={b} className={`pill ${buffer === b ? 'on' : ''}`} onClick={() => setBuffer(b)}>
                  {b === 0 ? 'None' : `${b} min`}
                </button>
              ))}
            </div>
            <p className="muted small">
              {buffer > 0
                ? `From ${preview.plan}, a banner asks you to write down tomorrow’s tasks, unless you already have. You can also move today’s leftovers to tomorrow.`
                : 'No planning window.'}
            </p>
          </div>
          <div>
            <span className="label">Reminders before it starts (up to {MAX_REMINDERS})</span>
            <div className="seg">
              {REMIND_CHOICES.map((m) => (
                <button type="button" key={m} className={`pill ${remind.includes(m) ? 'on' : ''}`} onClick={() => toggleRemind(m)} disabled={!remind.includes(m) && remind.length >= MAX_REMINDERS}>
                  {m} min
                </button>
              ))}
            </div>
            <p className="muted small">
              {remind.length ? `You’ll be reminded at ${preview.reminders}. Reminders wait until you’re out of a break, and they only appear while the app is open.` : 'No reminders.'}
              {' '}Your co-founder gets one heads-up about 15 minutes before.
            </p>
            {perm !== 'granted' && (
              <button type="button" className="btn soft sm" disabled={perm === 'denied'} onClick={async () => setPerm(await Notification.requestPermission())}>
                <BellRing size={15} /> {perm === 'denied' ? 'Notifications blocked in the browser' : 'Allow notifications for reminders'}
              </button>
            )}
          </div>
        </fieldset>
        {err && <p className="error">{err}</p>}
        <div className="row end">
          <button type="button" className="btn soft" onClick={onClose}>
            {locked ? 'Close' : 'Cancel'}
          </button>
          {!locked && (
            <button type="button" className="btn primary" onClick={save} disabled={busy}>
              Save off time
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

/* ---------------------------------------------------------------- planning tomorrow */

export function PlanTomorrow({ onClose }: { onClose: () => void }) {
  const { tasks, meId } = useData()
  const { patch } = useTaskActions()
  const tomorrow = dayKey(addDays(new Date(), 1))
  const t0 = today()
  const mine = tasks.filter((t) => t.owner === meId && !t.parent_id)
  const planned = mine.filter((t) => t.day === tomorrow)
  const leftovers = mine.filter((t) => t.status !== 'done' && (t.day === null ? false : t.day <= t0))
  return (
    <Modal title="Plan tomorrow" onClose={onClose}>
      <div className="form">
        <p className="muted">Get it out of your head so you can switch off. Add tomorrow’s tasks, or push today’s leftovers forward.</p>
        <h4 className="plan-h">Tomorrow ({planned.length})</h4>
        <div className="gt-list">
          {planned.map((t) => (
            <TaskRow key={t.id} t={t} compact />
          ))}
        </div>
        <AddTask day={tomorrow} autoOpen />
        {leftovers.length > 0 && (
          <>
            <h4 className="plan-h">
              Still open from today ({leftovers.length})
              <button type="button" className="btn soft sm" onClick={() => leftovers.forEach((t) => patch(t, { day: tomorrow }))}>
                Move all to tomorrow
              </button>
            </h4>
            <div className="gt-list">
              {leftovers.map((t) => (
                <div key={t.id} className="plan-left">
                  <TaskRow t={t} compact />
                  <button type="button" className="btn soft sm" onClick={() => patch(t, { day: tomorrow })}>
                    Tomorrow
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="row end">
          <button type="button" className="btn primary" onClick={onClose}>
            Done planning
          </button>
        </div>
      </div>
    </Modal>
  )
}

/* ---------------------------------------------------------------- banner */

/** Calm strip under the top bar: the wind-down window, then the off time itself. Only for you. */
export function OffBanner() {
  const { me, tasks, meId } = useData()
  const now = useNow(15_000)
  const st = offState(me, now)
  const [plan, setPlan] = useState(false)
  const tomorrow = dayKey(addDays(new Date(), 1))
  const planned = tasks.some((t) => t.owner === meId && !t.parent_id && t.day === tomorrow && t.status !== 'done')
  if (!st.on || (!st.active && !st.inBuffer)) return null
  if (st.active)
    return (
      <div className="off-banner active" role="status">
        <Moon size={18} />
        <span>
          <b>It’s your off time.</b> Rest. You’re back {whenLabel(st.endsAt!, now)}.{st.note ? ` Your note: “${st.note}”` : ''}
        </span>
      </div>
    )
  const left = Math.max(1, Math.ceil((st.nextStart! - now) / 60_000))
  return (
    <>
      <div className={`off-banner wind ${planned ? 'ok' : ''}`} role="status">
        <Sunrise size={18} />
        <span>
          <b>Wind down: {left} min to off time.</b> {planned ? 'Tomorrow is planned. Save your work and close up.' : 'Write down tomorrow’s tasks before you go.'}
        </span>
        <button className={`btn sm ${planned ? 'soft' : 'primary'}`} onClick={() => setPlan(true)}>
          <NotebookPen size={15} /> {planned ? 'Review tomorrow' : 'Plan tomorrow'}
        </button>
      </div>
      {plan && <PlanTomorrow onClose={() => setPlan(false)} />}
    </>
  )
}

/* ---------------------------------------------------------------- reminders */

/**
 * Wind-down reminders for me (up to three, never during a break) and one gentle heads-up when a teammate's
 * off time is about to start. Runs while the app is open.
 */
export function OffTimeWatch({ room }: { room: Occurrence | null }) {
  const { me, profiles, meId, tasks } = useData()
  const { self } = usePresence()
  const toast = useToast()
  const now = useNow(15_000)
  const fired = useRef<Set<string>>(loadFired())

  useEffect(() => {
    if (!me) return
    const set = fired.current
    const once = (key: string) => {
      if (set.has(key)) return false
      set.add(key)
      saveFired(set)
      return true
    }
    const st = offState(me, now)

    // Resting means a scheduled break or chat, or a break status you set. Reminders wait for you to be working again.
    const resting = (!!room && ['break', 'chat'].includes(phaseAt(room, now).phase)) || !!self().rstatus?.pause

    if (st.on && !st.active && !resting) {
      const { due } = dueReminders(me, now)
      const fresh = due.filter((d) => !set.has(d.key))
      if (fresh.length) {
        due.forEach((d) => set.add(d.key))
        saveFired(set)
        const left = Math.max(1, Math.ceil((st.nextStart! - now) / 60_000))
        const planNow = st.inBuffer
        const tomorrow = dayKey(addDays(new Date(), 1))
        const planned = tasks.some((t) => t.owner === meId && !t.parent_id && t.day === tomorrow && t.status !== 'done')
        const title = `Off time in ${minutesLabel(left)}`
        const body = left <= 5 ? 'Save your work and say goodbye. Time to switch off.' : planNow && !planned ? 'Start winding up: write down tomorrow’s tasks now.' : 'Start winding up. Finish what’s in front of you.'
        chime(left <= 5 ? 'ping' : 'break')
        toast({ title, body, tone: 'warn' })
        notify(title, body)
      }
    }
    // my off time has just begun (not when I open the app hours into it)
    if (st.active && st.startedAt !== null && now - st.startedAt < 10 * 60_000 && once(`on:${st.startedAt}`)) {
      chime('win')
      toast({ title: 'Off time. You’re done for today.', body: `Back ${whenLabel(st.endsAt!, now)}. Close up and rest.`, tone: 'warn' })
      notify('Off time', 'You’re done for today. Close up and rest.')
    }

    // teammates: one heads-up before, one when it starts
    for (const p of profiles) {
      if (p.id === meId) continue
      const o = offState(p, now)
      const first = p.name.split(' ')[0]
      if (o.on && !o.active && o.nextStart !== null && o.nextStart - now <= 15 * 60_000 && once(`soon:${p.id}:${o.nextStart}`)) {
        const left = Math.max(1, Math.ceil((o.nextStart - now) / 60_000))
        toast({ title: `${first}’s off time starts in ${left} min`, body: 'Wrap up anything you need from them.', tone: 'info' })
      }
      if (o.active && o.startedAt !== null && now - o.startedAt < 10 * 60_000 && once(`started:${p.id}:${o.startedAt}`)) {
        toast({ title: `${first} is off now`, body: o.note || `Back ${whenLabel(o.endsAt!, now)}.`, tone: 'info' })
      }
    }
  }, [now, me, profiles, meId, room, self, tasks, toast])

  return null
}
