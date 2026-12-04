import { useMemo, useState } from 'react'
import { Clock3, Crown, DoorOpen, Target, Trash2, TrendingUp } from 'lucide-react'
import { useApp } from '../App'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { supabase } from '../lib/supabase'
import { addDays, dayKey, fmtTime, startOfDay, DAY } from '../lib/time'
import { endOf, fmtHM, fmtHMS, isLive, labelColor, segments, todayMs, useTimer, workedMs, dayRange } from '../lib/track'
import { Avatar, Modal, Ring, useNow, useToast } from '../ui'
import { NudgeButton } from './TimerUI'
import type { Profile, WorkSession } from '../lib/types'

const H0 = 7
const H1 = 23

export default function Time() {
  const now = useNow(1000)
  const { profiles, meId, sessions } = useData()
  const ordered = useMemo(() => [...profiles].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0)), [profiles, meId])
  const me = ordered[0]
  const others = ordered.slice(1)

  return (
    <div className="time">
      <section className="time-top">
        {me && <Stopwatch p={me} now={now} />}
        <div className="mates">
          {others.map((p) => (
            <MateCard key={p.id} p={p} now={now} />
          ))}
          {others.length === 0 && (
            <div className="card mate-card empty">
              <b>Your co-founder's live timer shows here</b>
              <p className="muted small">Once he signs up, you both see each other's hours tick in real time, and you can nudge him when his timer is off.</p>
            </div>
          )}
          <Leader now={now} />
        </div>
      </section>

      <Timeline people={ordered} now={now} />

      <section className="time-grid">
        <WeekChart people={ordered} now={now} />
        <ByLabel people={ordered} now={now} />
      </section>

      <Heatmap people={ordered} now={now} />
      <Log people={ordered} now={now} sessions={sessions} />
    </div>
  )
}

function Stopwatch({ p, now }: { p: Profile; now: number }) {
  const { sessions } = useData()
  const { running } = useTimer()
  const { go } = useApp()
  const [goalOpen, setGoalOpen] = useState(false)
  const total = todayMs(sessions, p.id, now)
  const goal = (p.daily_goal_min ?? 360) * 60_000
  const stretch = running ? now - new Date(running.started_at).getTime() : 0
  const c = labelColor(running?.label ?? 'Deep work')
  const first = segments(sessions, p.id, ...dayRange(now), now)[0]

  return (
    <div className={`card stopwatch ${running ? 'on' : ''}`} style={{ ['--lc' as string]: c }}>
      <div className="sw-ring">
        <Ring pct={total / goal} size={230} stroke={16} color={c}>
          <span className="ring-phase">Today</span>
          <span className="sw-clock">{fmtHMS(total)}</span>
          <button className="sw-goal" onClick={() => setGoalOpen(true)}>
            <Target size={13} /> {Math.round((total / goal) * 100)}% of {fmtHM(goal)}
          </button>
        </Ring>
      </div>
      <div className="sw-side">
        <span className={`tag ${running ? 'live' : ''}`}>{running ? 'Counting' : 'Not counting'}</span>
        <h3 className="sw-label">
          <i /> {running ? running.label : 'Not in a block'}
        </h3>
        <p className="muted">
          {running ? (
            <>
              This stretch <b className="mono">{fmtHMS(stretch)}</b> · started {fmtTime(running.started_at)}
            </>
          ) : first ? (
            <>Started the day at {fmtTime(first.a)}. The clock restarts when you are back in a focus round.</>
          ) : (
            'Nothing logged yet today.'
          )}
        </p>
        <button className="btn big sw-btn primary" onClick={() => go('office')}>
          <DoorOpen size={22} />
          {running ? 'Back to the office' : 'Join a block'}
        </button>
        <p className="muted small">Time counts only while you are in a live block, in a focus round, and not on a break status. There is no manual start.</p>
      </div>
      {goalOpen && <GoalModal p={p} onClose={() => setGoalOpen(false)} />}
    </div>
  )
}

function GoalModal({ p, onClose }: { p: Profile; onClose: () => void }) {
  const [h, setH] = useState((p.daily_goal_min ?? 360) / 60)
  const save = async () => {
    await supabase.from('profiles').update({ daily_goal_min: Math.round(h * 60) }).eq('id', p.id)
    onClose()
  }
  return (
    <Modal title="Daily work goal" onClose={onClose}>
      <div className="form">
        <p className="muted">How many hours of real, timer-on work do you want each day?</p>
        <div className="goal-pick">
          {[3, 4, 5, 6, 7, 8, 9, 10].map((x) => (
            <button key={x} className={`pill ${h === x ? 'on' : ''}`} onClick={() => setH(x)}>
              {x}h
            </button>
          ))}
        </div>
        <div className="row end">
          <button className="btn soft" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Save goal
          </button>
        </div>
      </div>
    </Modal>
  )
}

function MateCard({ p, now }: { p: Profile; now: number }) {
  const { sessions } = useData()
  const { peers } = usePresence()
  const run = sessions.find((s) => s.user_id === p.id && isLive(s, now))
  const total = todayMs(sessions, p.id, now)
  const goal = (p.daily_goal_min ?? 360) * 60_000
  const lastEnd = sessions.filter((s) => s.user_id === p.id && s.ended_at).map((s) => endOf(s, now)).sort((a, b) => b - a)[0]
  const idle = !run && lastEnd && lastEnd > startOfDay(now).getTime() ? now - lastEnd : null
  const online = !!peers[p.id]
  return (
    <div className={`card mate-card ${run ? 'on' : ''}`} style={{ ['--lc' as string]: run ? labelColor(run.label) : '#cfc9be' }}>
      <div className="mate-top">
        <Avatar p={p} size={44} status={run ? 'focus' : online ? 'online' : 'offline'} />
        <div>
          <b>{p.name}</b>
          <span className="mate-state">
            {run ? (
              <>
                <i /> {run.label} · {fmtHMS(now - new Date(run.started_at).getTime())}
              </>
            ) : idle ? (
              `Timer off for ${fmtHM(idle)}`
            ) : online ? (
              'Online, timer not started'
            ) : (
              'Not here yet'
            )}
          </span>
        </div>
      </div>
      <div className="mate-clock">{fmtHMS(total)}</div>
      <div className="bar thin">
        <i style={{ width: `${Math.min(100, (total / goal) * 100)}%`, background: 'var(--lc)' }} />
      </div>
      <div className="row between">
        <span className="muted small">
          {Math.round((total / goal) * 100)}% of {fmtHM(goal)} goal
        </span>
        <NudgeButton p={p} className={`btn ${run ? 'soft' : 'primary'} sm nudge-btn`} />
      </div>
    </div>
  )
}

function Leader({ now }: { now: number }) {
  const { profiles, sessions, meId } = useData()
  if (profiles.length < 2) return null
  const from = startOfDay(addDays(now, -6)).getTime()
  const rows = profiles
    .map((p) => ({ p, day: todayMs(sessions, p.id, now), week: workedMs(sessions, p.id, from, now + 1, now) }))
    .sort((a, b) => b.day - a.day)
  return (
    <div className="card leader">
      <h3>
        <Crown size={16} /> Today's leader
      </h3>
      {rows.map((r, i) => (
        <div key={r.p.id} className={`leader-row ${i === 0 && r.day > 0 ? 'top' : ''}`}>
          <span className="rank">#{i + 1}</span>
          <Avatar p={r.p} size={26} />
          <b>{r.p.id === meId ? 'You' : r.p.name.split(' ')[0]}</b>
          <span className="mono">{fmtHM(r.day)}</span>
          <small className="muted">{fmtHM(r.week)} / 7d</small>
        </div>
      ))}
    </div>
  )
}

function Timeline({ people, now }: { people: Profile[]; now: number }) {
  const { sessions, meId } = useData()
  const s0 = startOfDay(now).getTime()
  const from = s0 + H0 * 3600_000
  const to = s0 + H1 * 3600_000
  const span = to - from
  const pos = (t: number) => `${((Math.min(Math.max(t, from), to) - from) / span) * 100}%`
  const hours = Array.from({ length: H1 - H0 + 1 }, (_, i) => H0 + i)
  return (
    <section className="card">
      <div className="card-head">
        <h2>
          <Clock3 size={18} /> Today, hour by hour
        </h2>
        <span className="muted small">Coloured bars are timer-on work. Gaps are breaks.</span>
      </div>
      <div className="tl">
        <div className="tl-hours">
          {hours.map((h) => (
            <span key={h} style={{ left: pos(s0 + h * 3600_000) }}>
              {h % 2 === 1 ? new Date(2026, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' }) : ''}
            </span>
          ))}
        </div>
        {people.map((p) => {
          const segs = segments(sessions, p.id, from, to, now)
          const total = todayMs(sessions, p.id, now)
          return (
            <div key={p.id} className="tl-row">
              <span className="tl-who">
                <Avatar p={p} size={26} /> <b>{p.id === meId ? 'You' : p.name.split(' ')[0]}</b>
                <small className="mono">{fmtHM(total)}</small>
              </span>
              <div className="tl-track">
                {hours.map((h) => (
                  <i key={h} className="tl-grid" style={{ left: pos(s0 + h * 3600_000) }} />
                ))}
                {segs.map(({ s, a, b }) => (
                  <span
                    key={s.id}
                    className={`tl-seg ${isLive(s, now) ? 'live' : ''}`}
                    style={{ left: pos(a), width: `calc(${pos(b)} - ${pos(a)})`, background: labelColor(s.label) }}
                    title={`${s.label}: ${fmtTime(a)} to ${isLive(s, now) ? 'now' : fmtTime(b)} (${fmtHM(b - a)})`}
                  />
                ))}
                {now > from && now < to && <i className="tl-now" style={{ left: pos(now) }} />}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function WeekChart({ people, now }: { people: Profile[]; now: number }) {
  const { sessions, meId } = useData()
  const days = Array.from({ length: 7 }, (_, i) => startOfDay(addDays(now, i - 6)))
  const data = days.map((d) => people.map((p) => workedMs(sessions, p.id, d.getTime(), d.getTime() + DAY, now)))
  const max = Math.max(4 * 3600_000, ...data.flat())
  const totals = people.map((_, j) => data.reduce((s, row) => s + row[j], 0))
  return (
    <section className="card">
      <div className="card-head">
        <h2>
          <TrendingUp size={18} /> Hours worked, last 7 days
        </h2>
      </div>
      <div className="wk-totals">
        {people.map((p, j) => (
          <div key={p.id} className="wk-total" style={{ ['--pc' as string]: p.color }}>
            <span>
              <i /> {p.id === meId ? 'You' : p.name.split(' ')[0]}
            </span>
            <b>{fmtHM(totals[j])}</b>
            <small className="muted">{fmtHM(totals[j] / 7)} a day on average</small>
          </div>
        ))}
      </div>
      <div className="week-chart">
        {days.map((d, i) => (
          <div key={d.toISOString()} className={`wc-day ${dayKey(d) === dayKey(now) ? 'today' : ''}`}>
            <div className="wc-bars">
              {people.map((p, j) => (
                <span key={p.id} className="wc-bar" style={{ height: `${(data[i][j] / max) * 100}%`, background: p.color }} title={`${p.name}: ${fmtHM(data[i][j])}`}>
                  {data[i][j] >= 15 * 60_000 && <em>{(data[i][j] / 3600_000).toFixed(1)}</em>}
                </span>
              ))}
            </div>
            <small>{d.toLocaleDateString([], { weekday: 'short' })}</small>
          </div>
        ))}
      </div>
    </section>
  )
}

function ByLabel({ people, now }: { people: Profile[]; now: number }) {
  const { sessions, meId } = useData()
  const [range, setRange] = useState<'today' | 'week'>('today')
  const from = range === 'today' ? startOfDay(now).getTime() : startOfDay(addDays(now, -6)).getTime()
  return (
    <section className="card">
      <div className="card-head">
        <h2>Where the time went</h2>
        <div className="seg">
          <button className={`pill ${range === 'today' ? 'on' : ''}`} onClick={() => setRange('today')}>
            Today
          </button>
          <button className={`pill ${range === 'week' ? 'on' : ''}`} onClick={() => setRange('week')}>
            7 days
          </button>
        </div>
      </div>
      <div className="bylabel">
        {people.map((p) => {
          const labels = [...new Set(sessions.filter((s) => s.user_id === p.id).map((s) => s.label))]
          const rows = labels.map((l) => ({ l, ms: workedMs(sessions, p.id, from, now + 1, now, l) })).filter((r) => r.ms > 0).sort((a, b) => b.ms - a.ms)
          const total = rows.reduce((s, r) => s + r.ms, 0)
          return (
            <div key={p.id} className="bl-person">
              <h4>
                <Avatar p={p} size={22} /> {p.id === meId ? 'You' : p.name.split(' ')[0]} <span className="mono muted">{fmtHM(total)}</span>
              </h4>
              {total > 0 && (
                <div className="bl-stack">
                  {rows.map((r) => (
                    <i key={r.l} style={{ width: `${(r.ms / total) * 100}%`, background: labelColor(r.l) }} title={`${r.l}: ${fmtHM(r.ms)}`} />
                  ))}
                </div>
              )}
              {rows.map((r) => (
                <div key={r.l} className="bl-row">
                  <i style={{ background: labelColor(r.l) }} />
                  <span>{r.l}</span>
                  <b className="mono">{fmtHM(r.ms)}</b>
                  <small className="muted">{Math.round((r.ms / total) * 100)}%</small>
                </div>
              ))}
              {rows.length === 0 && <p className="muted small">No time logged {range === 'today' ? 'today' : 'this week'}.</p>}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Heatmap({ people, now }: { people: Profile[]; now: number }) {
  const { sessions, meId } = useData()
  const weeks = 6
  const end = startOfDay(now)
  const monday = addDays(end, -((end.getDay() + 6) % 7))
  const startDay = addDays(monday, -(weeks - 1) * 7)
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(startDay, i))
  const shade = (ms: number) => (ms <= 0 ? 0 : ms < 2 * 3600_000 ? 1 : ms < 4 * 3600_000 ? 2 : ms < 6 * 3600_000 ? 3 : 4)
  return (
    <section className="card">
      <div className="card-head">
        <h2>Consistency</h2>
        <span className="legend-heat">
          Less <i className="h0" /> <i className="h1" /> <i className="h2" /> <i className="h3" /> <i className="h4" /> More
          <small className="muted"> (0, 2h, 4h, 6h+)</small>
        </span>
      </div>
      <div className="heat-wrap">
        {people.map((p) => (
          <div key={p.id} className="heat-person" style={{ ['--pc' as string]: p.color }}>
            <h4>
              <Avatar p={p} size={22} /> {p.id === meId ? 'You' : p.name.split(' ')[0]}
            </h4>
            <div className="heat">
              {days.map((d) => {
                const future = d.getTime() > now
                const ms = future ? 0 : workedMs(sessions, p.id, d.getTime(), d.getTime() + DAY, now)
                return <i key={d.toISOString()} className={`h${shade(ms)} ${future ? 'future' : ''}`} title={`${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}: ${fmtHM(ms)}`} />
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Log({ people, now, sessions }: { people: Profile[]; now: number; sessions: WorkSession[] }) {
  const { meId, profile } = useData()
  const toast = useToast()
  const [day, setDay] = useState(0)
  const d = startOfDay(addDays(now, day))
  const from = d.getTime()
  const list = sessions
    .filter((s) => people.some((p) => p.id === s.user_id))
    .filter((s) => new Date(s.started_at).getTime() < from + DAY && endOf(s, now) > from)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
  const del = async (s: WorkSession) => {
    if (!window.confirm('Delete this stretch of time?')) return
    const { error } = await supabase.from('sessions').delete().eq('id', s.id)
    if (error) toast({ title: 'Could not delete', body: error.message, tone: 'warn' })
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2>Session log</h2>
        <div className="row">
          <div className="seg">
            <button className={`pill ${day === 0 ? 'on' : ''}`} onClick={() => setDay(0)}>
              Today
            </button>
            <button className={`pill ${day === -1 ? 'on' : ''}`} onClick={() => setDay(-1)}>
              Yesterday
            </button>
          </div>
        </div>
      </div>
      {list.length === 0 ? (
        <p className="muted pad">No sessions {day === 0 ? 'yet today' : 'yesterday'}.</p>
      ) : (
        <div className="log">
          {list.map((s) => {
            const a = new Date(s.started_at).getTime()
            const b = endOf(s, now)
            const live = isLive(s, now)
            return (
              <div key={s.id} className={`log-row ${live ? 'live' : ''}`}>
                <Avatar p={profile(s.user_id)} size={26} />
                <i className="log-dot" style={{ background: labelColor(s.label) }} />
                <span className="log-label">{s.label}</span>
                {s.source === 'block' && <span className="tag">block</span>}
                <span className="muted mono log-time">
                  {fmtTime(a)} to {live ? 'now' : fmtTime(b)}
                </span>
                <b className="mono">{live ? fmtHMS(b - a) : fmtHM(b - a)}</b>
                {s.user_id === meId && !live ? (
                  <button className="icon-btn sm task-del" aria-label="Delete session" onClick={() => del(s)}>
                    <Trash2 size={14} />
                  </button>
                ) : (
                  <span className="icon-btn sm" aria-hidden />
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
