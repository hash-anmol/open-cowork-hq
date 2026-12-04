import { useState } from 'react'
import { Coffee, DoorOpen, Hand, PartyPopper, Play, Sparkles, Zap } from 'lucide-react'
import { useApp } from '../App'
import { useData } from '../lib/data'
import { usePresence, type Status } from '../lib/presence'
import { useLiveAndNext } from '../lib/useOcc'
import { fmtClock, fmtTime, phaseAt, today, ago, dayKey, occurrences } from '../lib/time'
import { level, streak, workedDays, xpOf } from '../lib/game'
import { OffChip } from './OffTime'
import { offState, whenLabel } from '../lib/offtime'
import { Avatar, AvatarStack, Empty, Ring, STATUS, blockColor, useNow } from '../ui'
import { supabase } from '../lib/supabase'
import { TaskList } from './Tasks'
import { NudgeButton } from './TimerUI'
import { StatusChip } from './StatusMenu'
import { fmtHM, fmtHMS, isLive, labelColor, todayMs } from '../lib/track'
import type { Occurrence, Profile } from '../lib/types'

export default function Office() {
  const now = useNow(1000)
  const { profiles, meId } = useData()
  const { live, next } = useLiveAndNext(now)
  const others = profiles.filter((p) => p.id !== meId)
  const ordered = [profiles.find((p) => p.id === meId)!, ...others].filter(Boolean)

  return (
    <div className="office">
      <section className="floor">
        {ordered.map((p) => (
          <Desk key={p.id} p={p} now={now} />
        ))}
        {others.length === 0 && (
          <div className="desk-card empty-desk">
            <div className="chair" aria-hidden />
            <b>Empty desk</b>
            <p className="muted">Send your co-founder the app link and the invite code. Once he is in, you can nudge him from here or by tapping his face in the top bar.</p>
          </div>
        )}
      </section>

      <section className="now-row">
        <NowCard live={live} next={next} now={now} />
        <ActivityFeed />
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Today on the floor</h2>
          <span className="muted">Tap a task to move it along</span>
        </div>
        <div className="today-cols">
          {ordered.map((p) => (
            <div key={p.id}>
              <h3 className="col-title">
                <Avatar p={p} size={24} /> {p.id === meId ? 'Your list' : `${p.name.split(' ')[0]}'s list`}
              </h3>
              <TaskList owner={p.id} day={today()} compact />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function Desk({ p, now }: { p: Profile; now: number }) {
  const { meId, attendance, activity, tasks, blocks, sessions } = useData()
  const { peers, ping, self } = usePresence()
  const { join } = useApp()
  const st = p.id === meId ? self() : peers[p.id]
  const status = (st?.status ?? 'offline') as Status | 'offline'
  const isMe = p.id === meId
  const len = (id: string) => {
    const b = blocks.find((x) => x.id === id)
    return b && (!b.kind || b.kind === 'focus') ? b.rounds * b.focus_min : 0
  }
  void len
  const worked = todayMs(sessions, p.id, now)
  const run = sessions.find((x) => x.user_id === p.id && isLive(x, now))
  const done = tasks.filter((t) => t.owner === p.id && t.status === 'done' && !!t.done_at && dayKey(t.done_at) === today()).length
  const lv = level(xpOf(activity, p.id))
  const s = streak(workedDays(attendance, p.id, sessions))
  const [sent, setSent] = useState<string | null>(null)

  const send = (kind: 'wave' | 'highfive' | 'knock' | 'coffee') => {
    ping({ kind, to: p.id })
    setSent(kind)
    setTimeout(() => setSent(null), 1500)
  }

  const off = offState(p, now)
  const inRoom = st?.room ? blocks.find((b) => st.room!.startsWith(b.id)) : null

  return (
    <div className={`desk-card ${status}`} style={{ ['--me' as string]: p.color }}>
      <div className="desk-top">
        <div className="desk-avatar">
          <Avatar p={p} size={68} status={status} />
          {status === 'focus' && <span className="headphones" aria-hidden />}
        </div>
        <div className="desk-who">
          <b>
            {p.name} {isMe && <em>you</em>}
          </b>
          {off.active ? (
            <OffChip p={p} now={now} />
          ) : st?.rstatus ? (
            <StatusChip s={st.rstatus} now={now} />
          ) : (
            <span className="status-pill" style={{ background: STATUS[status].color }}>
              {STATUS[status].label}
            </span>
          )}
          <span className="lvl">
            <Zap size={13} /> Lv {lv.lvl} {lv.title}
          </span>
        </div>
      </div>
      {off.active && off.note && <p className="off-note">“{off.note}”</p>}
      <div className="desk-doing">
        {st?.roomTitle ? (
          <>
            <span className="muted">In</span> <b>{st.roomTitle}</b>
            {st.pledge && <p>Working on: {st.pledge}</p>}
            {st.rstatus?.pause && <p className="muted">Timer paused while they {st.rstatus.text.toLowerCase()}.</p>}
            {st.endsAt && (
              <p className="mono-time">
                {status === 'focus' ? 'Focus ends in' : inRoom?.kind === 'chat' ? 'Chat ends in' : 'Break ends in'} {fmtClock(st.endsAt - now)}
              </p>
            )}
          </>
        ) : run ? (
          <>
            <span className="desk-timing" style={{ ['--lc' as string]: labelColor(run.label) }}>
              <i /> {run.label}
            </span>
            <p className="mono-time">On the clock for {fmtHMS(now - new Date(run.started_at).getTime())}</p>
          </>
        ) : status === 'offline' ? (
          <p className="muted">{p.last_seen ? `Not in the office. Last seen ${ago(p.last_seen)}.` : 'Not in the office right now.'}</p>
        ) : (
          <p className="muted">Hanging around the {st?.view ?? 'office'}.</p>
        )}
      </div>
      <div className="desk-stats">
        <span className="worked"><b>{fmtHM(worked)}</b> worked today</span>
        <span><b>{done}</b> tasks done</span>
        <span><b>{s}</b> day streak</span>
      </div>
      {!isMe && (
        <div className="desk-actions">
          <NudgeButton p={p} />
          <button className="btn soft sm" onClick={() => send('wave')} disabled={status === 'offline'}>
            <Hand size={16} /> {sent === 'wave' ? 'Waved!' : 'Wave'}
          </button>
          <button className="btn soft sm" onClick={() => send('highfive')} disabled={status === 'offline'}>
            <PartyPopper size={16} /> {sent === 'highfive' ? 'Sent!' : 'High five'}
          </button>
          {status === 'focus' ? (
            <button className="btn soft sm" onClick={() => send('knock')}>
              <DoorOpen size={16} /> {sent === 'knock' ? 'Knocked' : 'Knock'}
            </button>
          ) : (
            <button className="btn soft sm" onClick={() => send('coffee')} disabled={status === 'offline'}>
              <Coffee size={16} /> {sent === 'coffee' ? 'Asked' : 'Coffee?'}
            </button>
          )}
          {inRoom && st?.room && (
            <button
              className="btn primary sm"
              onClick={() => {
                const n = Date.now()
                const o = occurrences(inRoom, n - 36 * 3600_000, n + 36 * 3600_000).find((x) => x.key === st.room)
                if (o) join(o)
              }}
            >
              <Play size={16} /> Join them
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function NowCard({ live, next, now }: { live: Occurrence[]; next: Occurrence | null; now: number }) {
  const { join, book } = useApp()
  const { profile, meId } = useData()
  const { peers } = usePresence()
  const o = live[0] ?? next
  const { me } = useData()
  const off = offState(me, now)
  const quickStart = async () => {
    if (off.active) return // the buttons are disabled too, this guards a stale click
    const start = new Date(now)
    start.setSeconds(0, 0)
    const { data } = await supabase
      .from('blocks')
      .insert({ title: 'Quick focus', starts_at: start.toISOString(), focus_min: 50, break_min: 10, rounds: 1, color: 'orange', host: meId })
      .select()
      .single()
    if (data) join({ block: data, start: start.getTime(), end: start.getTime() + 60 * 60000, key: `${data.id}_${start.getTime()}` })
  }

  if (!o)
    return (
      <div className="card now-card">
        <Empty title="No blocks booked yet" hint="Book a work block or just start one now. Your co-founder sees it live.">
          <div className="row">
            <button className="btn primary" onClick={quickStart} disabled={off.active}>
              <Play size={18} /> Start 50-min focus now
            </button>
            <button className="btn soft" onClick={() => book()}>
              Plan a block
            </button>
          </div>
        </Empty>
      </div>
    )

  const ph = phaseAt(o, now)
  const isLive = o.start <= now
  // Only people actually in the room right now, not everyone who ever joined.
  const people = Object.values(peers).filter((x) => x.room === o.key).map((x) => profile(x.user_id))
  const c = blockColor(o.block.color)
  const ringColor = ph.phase === 'focus' ? '#ff7a3d' : ph.phase === 'break' ? '#22b07d' : ph.phase === 'chat' ? '#e0589a' : '#4f7cff'
  const total = ph.phase === 'lobby' ? Math.max(1, o.start - (now - 1)) : 0
  const pct = ph.phase === 'lobby' ? 1 - (o.start - now) / Math.max(total, 3600_000) : ph.pct

  return (
    <div className="card now-card" style={{ ['--tint' as string]: c.bg }}>
      <div className="now-left">
        <span className={`tag ${isLive ? 'live' : ''}`}>{isLive ? 'Live now' : 'Up next'}</span>
        <h2>{o.block.title}</h2>
        <p className="muted">
          {fmtTime(o.start)} to {fmtTime(o.end)} · {o.block.kind === 'chat' ? `Chat · ${o.block.rounds * o.block.focus_min} min` : `${o.block.rounds} × ${o.block.focus_min}/${o.block.break_min} min`}
          {dayKey(o.start) !== today() && ' · tomorrow'}
        </p>
        <div className="now-people">
          {people.length ? <AvatarStack people={people} size={30} /> : <span className="muted">{isLive ? 'Nobody is in it right now' : 'Nobody has joined yet'}</span>}
          {people.length > 0 && <span className="muted">{people.length} at the table</span>}
        </div>
        <div className="row">
          <button className="btn primary big" onClick={() => join(o)} disabled={off.active} title={off.active ? 'It’s your off time' : undefined}>
            <Play size={20} /> {off.active ? `Off until ${whenLabel(off.endsAt!, now)}` : isLive ? 'Join block' : 'Enter early'}
          </button>
          {live.length > 1 && <span className="muted">+{live.length - 1} more live</span>}
          {!isLive && (
            <button className="btn soft" onClick={quickStart} disabled={off.active}>
              <Sparkles size={16} /> Start one now
            </button>
          )}
        </div>
      </div>
      <Ring pct={pct} size={190} color={ringColor}>
        <span className="ring-phase">{ph.phase === 'lobby' ? 'Starts in' : ph.phase === 'focus' ? `Focus · round ${ph.round}` : ph.phase === 'chat' ? 'Chat time' : 'Break'}</span>
        <span className="ring-time">{fmtClock(ph.endsAt - now)}</span>
        <span className="ring-mic">{ph.micOpen ? 'Mics open' : 'Mics locked'}</span>
      </Ring>
    </div>
  )
}

function ActivityFeed() {
  const { activity, profile } = useData()
  const list = activity.slice(0, 14)
  return (
    <div className="card feed">
      <div className="card-head">
        <h2>Office buzz</h2>
      </div>
      {list.length === 0 ? (
        <p className="muted pad">Wins, joins and finished blocks show up here.</p>
      ) : (
        <ul>
          {list.map((a) => (
            <li key={a.id} className="feed-item">
              <Avatar p={profile(a.user_id)} size={28} />
              <span>
                <b>{profile(a.user_id)?.name.split(' ')[0] ?? 'Someone'}</b> {a.body}
                <small>{ago(a.created_at)}</small>
              </span>
              {a.xp > 0 && <em className="xp-tag">+{a.xp} XP</em>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
