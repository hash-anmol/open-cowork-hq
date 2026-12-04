import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, CameraOff, DoorOpen, MonitorUp, MonitorX, Square, Headphones, Lock, LogOut, Maximize2, Minimize2, Mic, MicOff, Music2, PenTool, Plus, Target, Trophy, Volume2, X } from 'lucide-react'
import confetti from 'canvas-confetti'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { supabase } from '../lib/supabase'
import { Mesh, type RemoteStreams } from '../lib/rtc'
import { TRACKS, chime, music, type Track } from '../lib/audio'
import { fmtClock, fmtTime, phaseAt, sameRun, today } from '../lib/time'
import { offState } from '../lib/offtime'
import { XP } from '../lib/game'
import { useTimer } from '../lib/track'
import { sinceLabel, type RoomStatus } from '../lib/roomstatus'
import { StatusChip, StatusMenu } from './StatusMenu'
import { Avatar, Modal, Ring, STATUS, notify, useNow, useToast } from '../ui'
import Chat from './Chat'
import Ideas from './Ideas'
import { TasksPanel } from './Tasks'
import { GoalCard, GoalModal } from './Goals'

const Boards = lazy(() => import('./Boards'))
type Side = 'block' | 'chat' | 'tasks' | 'goals' | 'ideas'
import type { Attendance, Occurrence, Profile } from '../lib/types'

export default function Room({ occ, onLeave, mini, onMini }: { occ: Occurrence; onLeave: () => void; mini: boolean; onMini: (m: boolean) => void }) {
  const now = useNow(1000)
  const { meId, me, profiles, attendance, tasks, act, profile } = useData()
  const { peers, setPresence, ping } = usePresence()
  const toast = useToast()
  const timer = useTimer()
  const timerRef = useRef(timer)
  timerRef.current = timer
  const ph = phaseAt(occ, now)
  const occIso = new Date(occ.start).toISOString()
  const mine = attendance.find((a) => a.user_id === meId && sameRun(a, occ))

  const mesh = useRef<Mesh | null>(null)
  const [remote, setRemote] = useState<RemoteStreams>({})
  const [selfCam, setSelfCam] = useState<MediaStream | null>(null)
  const [selfScreen, setSelfScreen] = useState<MediaStream | null>(null)
  const [shareErr, setShareErr] = useState('')
  const [micWanted, setMicWanted] = useState(false)
  const [micErr, setMicErr] = useState('')
  const [track, setTrack] = useState<Track>((me?.focus_music as Track) || 'rain')
  const [vol, setVol] = useState(music.volume)
  const [musicOn, setMusicOn] = useState(true)
  const [side, setSide] = useState<Side>('block')
  const [board, setBoard] = useState(false)
  const [wrap, setWrap] = useState(false)
  const [rs, setRs] = useState<RoomStatus | null>(null) // my status in this room: break, on a call, custom
  const [statusOpen, setStatusOpen] = useState(false)
  const [meshGen, setMeshGen] = useState(0) // bumps each time a fresh connection to the room is ready

  // Join: record attendance once, then connect the video mesh.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const existing = attendance.find((a) => a.user_id === meId && sameRun(a, occ))
      if (!existing) {
        const { error } = await supabase.from('attendance').insert({ block_id: occ.block.id, occ_start: occIso, user_id: meId })
        if (!error) {
          const onTime = Date.now() <= occ.start + 5 * 60_000
          await act('join', `joined “${occ.block.title}”`, XP.join + (onTime ? XP.onTime : 0))
        }
      }
      if (cancelled) return
      const m = new Mesh(occ.key, meId, setRemote)
      m.onScreenEnded = () => setSelfScreen(null)
      mesh.current = m
      await m.join()
      if (!cancelled) setMeshGen((g) => g + 1)
    })()
    return () => {
      cancelled = true
      mesh.current?.leave()
      mesh.current = null
      // A new connection starts with camera, screen and mic off, so the buttons must say the same.
      setSelfCam(null)
      setSelfScreen(null)
      setMicWanted(false)
      setRs(null)
      setStatusOpen(false)
      music.play('off')
      setPresence({ status: 'online', room: null, roomTitle: null, pledge: null, endsAt: null, camera: false, rstatus: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [occ.key])

  // Mic lock follows the phase.
  useEffect(() => {
    mesh.current?.setMicState(ph.micOpen, micWanted)
    if (!ph.micOpen && micWanted) setMicWanted(false)
  }, [ph.micOpen, micWanted, meshGen])

  // Presence + phase transitions.
  const lastPhase = useRef(ph.phase)
  useEffect(() => {
    setPresence({
      status: rs?.pause ? 'break' : ph.phase === 'focus' ? 'focus' : ph.phase === 'chat' ? 'online' : 'break',
      rstatus: rs,
      room: occ.key,
      roomTitle: occ.block.title,
      pledge: mine?.pledge ?? null,
      endsAt: ph.endsAt,
      camera: !!selfCam,
    })
    if (lastPhase.current !== ph.phase) {
      const was = lastPhase.current
      lastPhase.current = ph.phase
      if (ph.phase === 'focus') {
        // A new focus round starts the clock again: a break status has done its job.
        setRs((cur) => (cur?.pause ? null : cur))
        chime('start')
        notify('Focus time', `Round ${ph.round}. Mics are locked.`)
        toast({ title: `Round ${ph.round}: focus`, body: 'Mics locked. Go deep.', tone: 'info' })
      } else if (ph.phase === 'chat') {
        chime('break')
        toast({ title: 'Chat time', body: 'Mics are open. Talk it out.', tone: 'xp' })
      } else if (ph.phase === 'break') {
        chime('break')
        notify('Break time', 'Mics are open. Stretch and talk.')
        toast({ title: 'Break!', body: 'Mics are open. Stand up, stretch, talk.', tone: 'xp' })
      } else if (ph.phase === 'ended' && was !== 'ended') {
        chime('win')
        notify('Block complete', 'Log what you got done.')
        setWrap(true)
      }
    }
  }, [ph.phase, ph.round, ph.endsAt, occ.key, occ.block.title, mine?.pledge, selfCam, rs, setPresence, toast])

  // Time tracking: it counts only while you are in this block, in a focus round, with no pause status (break, meal...).
  // There is no stopwatch to start by hand any more, so joining the call is the only way to be on the clock.
  const off = offState(me, now)
  const paused = !!rs?.pause || off.active
  useEffect(() => {
    const t = timerRef.current
    // Focus rounds and chat blocks (meetings) are work; breaks are not.
    if ((ph.phase === 'focus' || ph.phase === 'chat') && !paused) {
      if (!t.running || t.running.block_key !== occ.key) t.start(occ.block.title, { source: 'block', blockKey: occ.key })
    } else void t.pause()
  }, [ph.phase, occ.key, occ.block.title, paused])
  useEffect(() => () => void timerRef.current.pause(), [])

  // My off time has begun: stop the clock and ask me to log the block and leave. It can't be dismissed back into work.
  useEffect(() => {
    if (off.active) setWrap(true)
  }, [off.active])

  // Tell me when someone in the room sets or clears a status.
  const seenStatus = useRef<Record<string, string>>({})
  useEffect(() => {
    for (const p of Object.values(peers)) {
      if (p.user_id === meId || p.room !== occ.key) continue
      const key = p.rstatus ? `${p.rstatus.emoji} ${p.rstatus.text}` : ''
      const before = seenStatus.current[p.user_id] ?? ''
      if (key === before) continue
      seenStatus.current[p.user_id] = key
      const name = profile(p.user_id)?.name.split(' ')[0] ?? 'Teammate'
      if (key) toast({ title: `${name}: ${key}`, body: p.rstatus?.pause ? 'Their timer is paused.' : undefined, tone: 'info' })
      else if (before) toast({ title: `${name} is back`, tone: 'info' })
    }
  }, [peers, occ.key, meId, profile, toast])
  useEffect(() => {
    seenStatus.current = {}
  }, [occ.key])

  // Music: plays during focus, pauses on breaks so you can talk.
  useEffect(() => {
    music.play(musicOn && (ph.phase === 'focus' || ph.phase === 'lobby') ? track : 'off')
  }, [musicOn, track, ph.phase])

  const toggleCam = async () => {
    const s = await mesh.current?.setCamera(!selfCam)
    setSelfCam(s ?? null)
  }
  const toggleScreen = async () => {
    setShareErr('')
    if (!navigator.mediaDevices?.getDisplayMedia) return setShareErr('Screen sharing needs Chrome, Edge or Safari on a computer.')
    const s = await mesh.current?.setScreen(!selfScreen)
    if (!selfScreen && !s) setShareErr('Screen share was cancelled or blocked.')
    setSelfScreen(s ?? null)
  }
  const toggleMic = async () => {
    if (!ph.micOpen) return
    setMicErr('')
    if (!micWanted) {
      const ok = await mesh.current?.enableMic()
      if (!ok) return setMicErr('Allow microphone access in your browser to talk.')
    }
    setMicWanted(!micWanted)
  }

  const here = useMemo(() => {
    const ids = [...new Set([...Object.values(peers).filter((p) => p.room === occ.key).map((p) => p.user_id), ...Object.keys(remote)])]
    if (!ids.includes(meId)) ids.unshift(meId)
    else ids.sort((a, b) => (a === meId ? -1 : b === meId ? 1 : 0))
    return ids.map((id) => profile(id)).filter(Boolean) as Profile[]
  }, [peers, remote, occ.key, meId, profile])

  const pledges = attendance.filter((a) => sameRun(a, occ))
  const ringColor = ph.phase === 'focus' ? '#ff7a3d' : ph.phase === 'break' ? '#22b07d' : ph.phase === 'chat' ? '#e0589a' : '#4f7cff'
  const phaseWord = ph.phase === 'focus' ? 'Deep focus' : ph.phase === 'break' ? 'Break time' : ph.phase === 'chat' ? 'Chat time' : ph.phase === 'lobby' ? 'Warming up' : 'Block done'

  const others = here.filter((p) => p.id !== meId)
  const canEnd = occ.block.host === meId && occ.block.repeat === 'none' && others.length === 0 && now > occ.start && ph.phase !== 'ended'
  const leave = async () => {
    if (canEnd) {
      // A one-off block you started and are alone in ends when you leave, so nobody sees a ghost session.
      const mins = Math.max(1, Math.ceil((Date.now() - occ.start) / 60_000))
      await supabase.from('blocks').update({ rounds: 1, focus_min: mins, break_min: 0 }).eq('id', occ.block.id)
    }
    onLeave()
  }
  const spotlight = selfScreen ? { id: meId, stream: selfScreen, me: true } : (() => {
    const id = Object.keys(remote).find((k) => remote[k].screen)
    return id ? { id, stream: remote[id].stream, me: false } : null
  })()

  const nav: { id: Side | 'board'; label: string; icon: typeof Target }[] = [
    { id: 'board', label: 'Whiteboard', icon: PenTool },
  ]
  const openNav = (id: Side | 'board') => {
    if (id === 'board') return setBoard((b) => !b)
    setSide(id)
  }

  return (
    <div className={`room ${ph.phase} ${mini ? 'mini' : ''}`}>
      {mini && (
        <div className="room-mini" style={{ borderColor: ringColor }}>
          <MiniVideo remote={remote} />
          <div className="rmini-info">
            <span className="rm-phase" style={{ color: ringColor }}>{phaseWord}</span>
            <b className="rm-clock">{fmtClock(ph.endsAt - now)}</b>
            <small className="muted">{rs ? `${rs.emoji} ${rs.text}${rs.pause ? ' · timer paused' : ''}` : occ.block.title}</small>
          </div>
          <div className="rmini-actions">
            <button className="icon-btn" onClick={() => onMini(false)} aria-label="Back to the room" title="Back to the room">
              <Maximize2 size={18} />
            </button>
            <button className="icon-btn" onClick={leave} aria-label="Leave" title="Leave the block">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      )}
      <header className="room-head">
        <div>
          <span className="tag live">Live</span>
          <h2>{occ.block.title}</h2>
          <p className="muted">
            {fmtTime(occ.start)} to {fmtTime(occ.end)}
            {occ.block.kind !== 'chat' && ` · round ${Math.max(1, ph.round)} of ${occ.block.rounds}`}
          </p>
        </div>
        <nav className="room-nav" aria-label="Open while you work">
          {nav.map((n) => (
            <button key={n.id} className={`room-nav-btn ${(n.id === 'board' ? board : side === n.id) ? 'on' : ''}`} onClick={() => openNav(n.id)}>
              <n.icon size={16} /> {n.label}
            </button>
          ))}
        </nav>
        <div className="row">
          <button className="btn soft" onClick={() => onMini(true)} title="Shrink the call and use the rest of the app">
            <Minimize2 size={16} /> Minimize
          </button>
          <button className="btn soft" onClick={() => setWrap(true)}>
            <Trophy size={16} /> Finish and log
          </button>
          <button className="btn soft danger" onClick={leave} title={canEnd ? 'You are alone in a one-off block, so leaving ends it' : 'Leave the block'}>
            {canEnd ? <Square size={16} /> : <LogOut size={16} />} {canEnd ? 'End session' : 'Leave'}
          </button>
        </div>
      </header>

      <div className="room-main">
        <section className="room-center">
          <div className="room-ring-mobile" style={{ borderColor: ringColor }}>
            <span className="rm-phase" style={{ color: ringColor }}>{phaseWord}</span>
            <span className="rm-clock">{fmtClock(ph.endsAt - now)}</span>
            <span className={`ring-mic ${ph.micOpen ? 'open' : ''}`}>
              {ph.micOpen ? <Mic size={13} /> : <Lock size={13} />} {ph.micOpen ? 'Mics open' : 'Locked'}
            </span>
          </div>
          {spotlight && (
            <div className={`spotlight ${spotlight.me ? 'self' : ''}`}>
              {spotlight.me ? (
                <div className="presenting">
                  <MonitorUp size={34} />
                  <b>You are presenting your screen</b>
                  <span className="muted">Your teammate sees it here. Your own copy is hidden so it doesn't echo.</span>
                  <button className="btn soft sm" onClick={toggleScreen}>
                    <MonitorX size={15} /> Stop presenting
                  </button>
                </div>
              ) : (
                <ScreenView stream={spotlight.stream} />
              )}
              <span className="spot-label">
                <MonitorUp size={14} /> {spotlight.me ? 'Presenting' : `${profile(spotlight.id)?.name.split(' ')[0] ?? 'Teammate'} is sharing their screen`}
              </span>
            </div>
          )}
          {rs && (
            <div className={`status-banner ${rs.pause ? 'paused' : ''}`}>
              <span>
                <b>
                  {rs.emoji} {rs.text}
                </b>{' '}
                · {sinceLabel(now - rs.since)} {rs.pause ? '· your timer is paused' : '· visible to everyone here'}
              </span>
              <button className="btn primary sm" onClick={() => setRs(null)}>
                {rs.pause ? 'Back to work' : 'Clear'}
              </button>
            </div>
          )}
          <div className={`tiles n${Math.min(here.length, 4)} ${spotlight ? 'strip' : ''}`}>
            {here.map((p) => {
              const r = remote[p.id]
              const isMe = p.id === meId
              return (
                <Tile
                  key={p.id}
                  p={p}
                  isMe={isMe}
                  stream={isMe ? selfCam : r?.stream}
                  video={isMe ? !!selfCam : !!r && (r.camera || r.screen) && !(r.screen && spotlight?.id === p.id)}
                  screen={!isMe && !!r?.screen}
                  link={isMe ? 'connected' : r?.state ?? 'new'}
                  status={peers[p.id]?.status ?? 'focus'}
                  pledge={pledges.find((a) => a.user_id === p.id)?.pledge ?? null}
                  talking={ph.micOpen}
                  rstatus={isMe ? rs : peers[p.id]?.rstatus ?? null}
                  now={now}
                />
              )
            })}
          </div>

          <div className="dock">
            <div className="dock-status">
              {statusOpen && <StatusMenu current={rs} onPick={setRs} onClose={() => setStatusOpen(false)} />}
              <button
                data-status-btn
                className={`dock-btn ${rs ? (rs.pause ? 'on away' : 'on') : ''}`}
                onClick={() => setStatusOpen((o) => !o)}
                aria-label="Set a status"
                aria-expanded={statusOpen}
              >
                <span className="dock-emoji">{rs?.emoji ?? '☕'}</span>
                <span>{rs ? rs.text : 'Status'}</span>
              </button>
            </div>
            <button className={`dock-btn ${selfCam ? 'on' : ''}`} onClick={toggleCam} aria-label="Camera">
              {selfCam ? <Camera size={20} /> : <CameraOff size={20} />}
              <span>{selfCam ? 'Camera on' : 'Camera off'}</span>
            </button>
            <button className={`dock-btn ${selfScreen ? 'on share' : ''}`} onClick={toggleScreen} aria-label="Share screen">
              {selfScreen ? <MonitorX size={20} /> : <MonitorUp size={20} />}
              <span>{selfScreen ? 'Stop sharing' : 'Share screen'}</span>
            </button>
            <button className={`dock-btn ${micWanted ? 'on' : ''} ${!ph.micOpen ? 'locked' : ''}`} onClick={toggleMic} aria-label="Microphone" disabled={!ph.micOpen}>
              {!ph.micOpen ? <Lock size={20} /> : micWanted ? <Mic size={20} /> : <MicOff size={20} />}
              <span>{!ph.micOpen ? `Opens in ${fmtClock(ph.endsAt - now)}` : micWanted ? 'Mic on' : 'Mic off'}</span>
            </button>
            <div className="dock-music">
              <button className={`dock-btn ${musicOn ? 'on' : ''}`} onClick={() => setMusicOn(!musicOn)} aria-label="Focus music">
                {musicOn ? <Headphones size={20} /> : <Music2 size={20} />}
                <span>{musicOn ? 'Music on' : 'Music off'}</span>
              </button>
              <select value={track} onChange={(e) => setTrack(e.target.value as Track)} aria-label="Focus sound">
                {TRACKS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <label className="vol">
                <Volume2 size={16} />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={vol}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    setVol(v)
                    music.setVolume(v)
                  }}
                  aria-label="Volume"
                />
              </label>
            </div>
            {ph.phase === 'focus' && profiles.length > 1 && (
              <button
                className="dock-btn"
                onClick={() => {
                  profiles.filter((p) => p.id !== meId).forEach((p) => ping({ kind: 'knock', to: p.id, note: `From inside “${occ.block.title}”` }))
                  toast({ title: 'Knock sent', body: 'They will see it without the mic.' })
                }}
              >
                <DoorOpen size={20} />
                <span>Knock</span>
              </button>
            )}
          </div>
          {(micErr || shareErr) && <p className="error center">{micErr || shareErr}</p>}
          {ph.phase === 'focus' && <p className="muted center small">Music pauses on breaks. If something is urgent, knock or use chat.</p>}
        </section>

        <aside className="room-side">
          <div className="room-timer">
            <Ring pct={ph.phase === 'lobby' ? 0 : ph.pct} size={170} stroke={13} color={ringColor}>
              <span className="ring-phase">{phaseWord}</span>
              <span className="ring-time">{fmtClock(ph.endsAt - now)}</span>
              <span className={`ring-mic ${ph.micOpen ? 'open' : ''}`}>
                {ph.micOpen ? <Mic size={13} /> : <Lock size={13} />} {ph.micOpen ? 'Mics open' : 'Mics locked'}
              </span>
            </Ring>
          </div>
          <div className="side-tabs" role="tablist">
            {([
              ['block', 'This block'],
              ['tasks', 'Tasks'],
              ['goals', 'Goals'],
              ['ideas', 'Ideas'],
              ['chat', 'Chat'],
            ] as [Side, string][]).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={side === id} className={`pill ${side === id ? 'on' : ''}`} onClick={() => setSide(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="side-body">
            {side === 'chat' && <Chat compact />}
            {side === 'block' && <BlockPlan myStatus={rs} occ={occ} mine={mine} pledges={pledges} here={here.map((p) => p.id)} tasks={tasks.filter((t) => t.owner === meId && t.status !== 'done' && !t.parent_id && (t.day === null || t.day <= today()))} />}
            {side === 'tasks' && <TasksPanel />}
            {side === 'goals' && <SideGoals />}
            {side === 'ideas' && <Ideas />}
          </div>
        </aside>

        {board && (
          <div className="room-overlay" role="dialog" aria-label="Whiteboard">
            <button className="btn soft sm overlay-close" onClick={() => setBoard(false)}>
              <X size={16} /> Back to the table
            </button>
            <Suspense fallback={<div className="boot inline">Rolling out the whiteboard...</div>}>
              <Boards />
            </Suspense>
          </div>
        )}
      </div>
      {wrap && <WrapUp occ={occ} mine={mine} forced={off.active} onClose={() => (off.active ? onLeave() : setWrap(false))} onLeave={onLeave} />}
    </div>
  )
}

function SideGoals() {
  const { goals } = useData()
  const [adding, setAdding] = useState(false)
  const active = goals.filter((g) => !g.archived).sort((a, b) => a.created_at.localeCompare(b.created_at))
  return (
    <div className="side-goals">
      <button className="btn soft sm" onClick={() => setAdding(true)}>
        <Plus size={16} /> New goal
      </button>
      {active.length === 0 && <p className="muted small">No goals yet. Set the outcome this block is for.</p>}
      {active.map((g) => (
        <GoalCard key={g.id} g={g} />
      ))}
      {adding && <GoalModal onClose={() => setAdding(false)} />}
    </div>
  )
}

function ScreenView({ stream }: { stream: MediaStream }) {
  const v = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (v.current) v.current.srcObject = stream
  }, [stream])
  return <video ref={v} autoPlay playsInline muted className="screen-video" />
}

function Tile({ p, isMe, stream, video, screen, link, status, pledge, talking, rstatus, now }: { p: Profile; isMe: boolean; stream: MediaStream | null | undefined; video: boolean; screen: boolean; link: RTCPeerConnectionState; status: string; pledge: string | null; talking: boolean; rstatus: RoomStatus | null; now: number }) {
  const vid = useRef<HTMLVideoElement>(null)
  const aud = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    if (vid.current && stream && vid.current.srcObject !== stream) vid.current.srcObject = stream
    if (aud.current && stream && !isMe && aud.current.srcObject !== stream) {
      aud.current.srcObject = stream
      aud.current.play().catch(() => {})
    }
  }, [stream, isMe, video])
  const st = STATUS[(status as keyof typeof STATUS) ?? 'focus'] ?? STATUS.focus
  const linking = !isMe && link !== 'connected'
  return (
    <div className={`tile ${video ? 'cam' : ''} ${rstatus?.pause ? 'away' : ''}`} style={{ ['--me' as string]: p.color }}>
      {video && stream ? <video ref={vid} autoPlay playsInline muted className={isMe ? 'mirror' : screen ? 'contain' : ''} /> : <Avatar p={p} size={92} status={status as 'focus'} />}
      {!isMe && <audio ref={aud} autoPlay />}
      <div className="tile-label">
        <b>{isMe ? 'You' : p.name.split(' ')[0]}</b>
        <span style={{ color: st.color }}>{rstatus?.pause ? 'away' : talking ? 'can talk' : 'heads down'}</span>
      </div>
      {rstatus && <StatusChip s={rstatus} now={now} className="tile-status" />}
      {linking && <span className="tile-link">{link === 'failed' ? 'Video could not connect. Retrying...' : 'Connecting video...'}</span>}
      {pledge && (
        <p className="tile-pledge" title={pledge}>
          <Target size={13} /> <span>{pledge}</span>
        </p>
      )}
    </div>
  )
}

/** First teammate video or shared screen, for the minimized card. */
function MiniVideo({ remote }: { remote: RemoteStreams }) {
  const ref = useRef<HTMLVideoElement>(null)
  const hit = Object.values(remote).find((r) => r.screen || r.camera)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = hit?.stream ?? null
  }, [hit?.stream])
  if (!hit) return null
  return <video ref={ref} className="rmini-video" autoPlay playsInline muted />
}

function BlockPlan({ occ, mine, pledges, here, tasks, myStatus }: { occ: Occurrence; mine?: Attendance; pledges: Attendance[]; here: string[]; tasks: { id: string; title: string }[]; myStatus: RoomStatus | null }) {
  const { peers } = usePresence()
  const clock = useNow(30_000)
  const { profile, meId } = useData()
  const [text, setText] = useState(mine?.pledge ?? '')
  const [editing, setEditing] = useState(!mine?.pledge)
  useEffect(() => {
    if (mine?.pledge) setText(mine.pledge)
  }, [mine?.pledge])
  const save = async (value: string, taskId?: string) => {
    const v = value.trim()
    if (!v || !mine) return
    await supabase.from('attendance').update({ pledge: v }).eq('id', mine.id)
    if (taskId) await supabase.from('tasks').update({ status: 'doing' }).eq('id', taskId)
    setEditing(false)
  }
  const atTable = [...new Set([...here, ...pledges.map((a) => a.user_id)])]
  return (
    <div className="pledges">
      <div className="bp-card">
        <span className="bp-step">Your goal for this block</span>
        {!editing && mine?.pledge ? (
          <div className="bp-set">
            <p>{mine.pledge}</p>
            <button className="link" onClick={() => setEditing(true)}>
              Change
            </button>
          </div>
        ) : (
          <>
            <p className="muted small">One line: what will be finished when the timer ends? Your teammate sees it on your video tile.</p>
            <form
              className="bp-form"
              onSubmit={(e) => {
                e.preventDefault()
                save(text)
              }}
            >
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Send 30 outreach DMs" aria-label="Goal for this block" autoFocus />
              <button className="btn primary sm" disabled={!text.trim() || !mine}>
                Set
              </button>
            </form>
            {tasks.length > 0 && (
              <>
                <span className="muted small">Or tap one of your tasks:</span>
                <div className="bp-tasks">
                  {tasks.slice(0, 6).map((t) => (
                    <button key={t.id} className="bp-task" onClick={() => save(t.title, t.id)}>
                      {t.title}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
      <h4>At the table</h4>
      {atTable.map((id) => {
        const a = pledges.find((x) => x.user_id === id)
        const present = here.includes(id)
        return (
          <div key={id} className={`pledge-row ${present ? '' : 'left'}`}>
            <Avatar p={profile(id)} size={30} />
            <div>
              <b>
                {id === meId ? 'You' : profile(id)?.name} {!present && <span className="tag">left</span>}
              </b>
              {present && (id === meId ? myStatus : peers[id]?.rstatus) && <StatusChip s={(id === meId ? myStatus : peers[id]?.rstatus)!} now={clock} />}
              <p>{a?.pledge ?? <span className="muted">No goal set yet</span>}</p>
              {a?.result && <span className={`result ${a.result}`}>{a.result === 'done' ? 'Done' : a.result === 'partly' ? 'Partly' : 'Not done'}</span>}
            </div>
          </div>
        )
      })}
      <p className="muted small">
        {occ.block.kind === 'chat'
          ? `Chat block, ${occ.block.rounds * occ.block.focus_min} min. Mics stay open and your time counts.`
          : `${occ.block.focus_min} min focus${occ.block.break_min ? `, ${occ.block.break_min} min break` : ''}${occ.block.rounds > 1 ? `, ${occ.block.rounds} rounds` : ''}.`}
      </p>
    </div>
  )
}

function WrapUp({ occ, mine, forced, onClose, onLeave }: { occ: Occurrence; mine?: Attendance; forced?: boolean; onClose: () => void; onLeave: () => void }) {
  const { act, tasks, meId } = useData()
  const [result, setResult] = useState<'done' | 'partly' | 'not'>('done')
  const [proof, setProof] = useState('')
  const [busy, setBusy] = useState(false)
  const already = !!mine?.result
  const submit = async () => {
    if (!mine) return
    setBusy(true)
    await supabase.from('attendance').update({ result, proof: proof.trim() || null, finished_at: new Date().toISOString() }).eq('id', mine.id)
    if (!already) {
      const xp = result === 'done' ? XP.blockDone : result === 'partly' ? XP.blockPartly : 0
      await act('block', `${result === 'done' ? 'crushed' : result === 'partly' ? 'pushed through' : 'showed up for'} “${occ.block.title}”${proof.trim() ? `: ${proof.trim().slice(0, 80)}` : ''}`, xp)
    }
    if (result === 'done' && mine.pledge) {
      const t = tasks.find((x) => x.owner === meId && x.status !== 'done' && mine.pledge!.startsWith(x.title))
      if (t) {
        await supabase.from('tasks').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', t.id)
        await act('task', `closed “${t.title}”`, XP.task)
      }
    }
    if (result !== 'not') {
      chime('win')
      confetti({ particleCount: 140, spread: 100, origin: { y: 0.6 }, colors: ['#4f7cff', '#ff7a3d', '#22b07d', '#f5c542', '#ff4f8b'] })
    }
    setBusy(false)
    onClose()
    onLeave()
  }
  return (
    <Modal title={forced ? 'Off time: log it and leave' : 'How did the block go?'} onClose={onClose}>
      <div className="form">
        {forced && <p className="off-lock">It’s your off time, so the clock has stopped. Log how the block went, then close up.</p>}
        {mine?.pledge && (
          <p className="pledge-quote">
            You pledged: <b>{mine.pledge}</b>
          </p>
        )}
        <div className="result-pick">
          {(['done', 'partly', 'not'] as const).map((r) => (
            <button key={r} type="button" className={`result-btn ${r} ${result === r ? 'on' : ''}`} onClick={() => setResult(r)}>
              <b>{r === 'done' ? 'Done' : r === 'partly' ? 'Partly' : 'Not done'}</b>
              <small>{r === 'done' ? `+${XP.blockDone} XP` : r === 'partly' ? `+${XP.blockPartly} XP` : 'No XP, honest log'}</small>
            </button>
          ))}
        </div>
        <label>
          Proof (link, number or one line)
          <input value={proof} onChange={(e) => setProof(e.target.value)} placeholder="e.g. 32 DMs sent, figma.com/..., PR merged" />
        </label>
        {already && <p className="muted small">Already logged. This updates your entry without extra XP.</p>}
        <div className="row end">
          <button className="btn soft" onClick={onClose}>
            {forced ? 'Leave without logging' : 'Keep working'}
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !mine}>
            Log it and leave
          </button>
        </div>
      </div>
    </Modal>
  )
}
