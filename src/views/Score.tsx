import { useEffect, useState } from 'react'
import { Award, Flame, Lock, Zap } from 'lucide-react'
import { useData } from '../lib/data'
import { badges, focusMinutes, level, streak, teamStreak, workedDays, xpOf } from '../lib/game'
import { dayRange, workedMs } from '../lib/track'
import { addDays, dayKey } from '../lib/time'
import { Avatar } from '../ui'

export default function Score() {
  const { profiles, activity, attendance, tasks, blocks, meId, sessions } = useData()
  const len = (id: string) => {
    const b = blocks.find((x) => x.id === id)
    return b && (!b.kind || b.kind === 'focus') ? b.rounds * b.focus_min : 0
  }
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const days = Array.from({ length: 7 }, (_, i) => dayKey(addDays(new Date(), i - 6)))
  // Tracked time is what the timer really counted. Logged blocks cover older days from before tracking existed.
  // Take the larger of the two per day so nothing is counted twice.
  const series = profiles.map((p) => ({
    p,
    mins: days.map((d) => {
      const tracked = Math.round(workedMs(sessions, p.id, ...dayRange(new Date(d + 'T12:00')), now) / 60_000)
      return Math.max(tracked, focusMinutes(attendance, p.id, len, d))
    }),
  }))
  const max = Math.max(60, ...series.flatMap((s) => s.mins))
  const ts = teamStreak(attendance, profiles.map((p) => p.id), sessions)
  const weekTotal = series.reduce((s, x) => s + x.mins.reduce((a, b) => a + b, 0), 0)
  const ranked = [...profiles].sort((a, b) => xpOf(activity, b.id) - xpOf(activity, a.id))

  return (
    <div className="score">
      <section className="score-hero card">
        <div className="flame-big" aria-hidden>
          <Flame size={64} />
        </div>
        <div>
          <span className="tag">Team streak</span>
          <h2 className="huge">{ts} {ts === 1 ? 'day' : 'days'}</h2>
          <p className="muted">Counts days when everyone who is active logs a block or tracks 10+ minutes. {weekTotal} focus minutes together this week.</p>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Focus minutes, last 7 days</h2>
          <div className="legend">
            {profiles.map((p) => (
              <span key={p.id}>
                <i style={{ background: p.color }} /> {p.id === meId ? 'You' : p.name.split(' ')[0]}
              </span>
            ))}
          </div>
        </div>
        <div className="week-chart">
          {days.map((d, i) => (
            <div key={d} className="wc-day">
              <div className="wc-bars">
                {series.map((s) => (
                  <span key={s.p.id} className="wc-bar" style={{ height: `${(s.mins[i] / max) * 100}%`, background: s.p.color }} title={`${s.p.name}: ${s.mins[i]} min`}>
                    {s.mins[i] > 0 && <em>{s.mins[i]}</em>}
                  </span>
                ))}
              </div>
              <small>{new Date(d + 'T12:00').toLocaleDateString([], { weekday: 'short' })}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="player-grid">
        {ranked.map((p, rank) => {
          const xp = xpOf(activity, p.id)
          const lv = level(xp)
          const bs = badges(p.id, attendance, tasks, activity)
          return (
            <div key={p.id} className="player card">
              <div className="player-top">
                <span className="rank">#{rank + 1}</span>
                <Avatar p={p} size={56} ring />
                <div>
                  <b>{p.name}</b>
                  <span className="muted">
                    <Zap size={14} /> Level {lv.lvl} · {lv.title}
                  </span>
                </div>
                <span className="chip streak sm">
                  <Flame size={14} /> {streak(workedDays(attendance, p.id, sessions))}
                </span>
              </div>
              <div className="xpbar">
                <i style={{ width: `${lv.pct * 100}%`, background: p.color }} />
                <span>
                  {xp} XP · {lv.toNext} to next level
                </span>
              </div>
              <div className="badges">
                {bs.map((b) => (
                  <span key={b.id} className={`badge-tile ${b.got ? 'got' : ''}`} title={b.desc}>
                    {b.got ? <Award size={20} /> : <Lock size={16} />}
                    <b>{b.name}</b>
                    <small>{b.desc}</small>
                  </span>
                ))}
              </div>
            </div>
          )
        })}
      </section>

      <section className="card how-xp">
        <h2>How XP works</h2>
        <ul>
          <li><b>+10</b> joining a block, <b>+5</b> more if on time</li>
          <li><b>+30</b> finishing a block with "done", <b>+15</b> for "partly"</li>
          <li><b>+5</b> closing a task, <b>+3</b> moving a goal, <b>+50</b> hitting it</li>
          <li><b>+2</b> dropping an idea or opening a board</li>
        </ul>
      </section>
    </div>
  )
}
