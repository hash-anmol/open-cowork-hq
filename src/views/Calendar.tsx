import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Coffee, MessageCircle, Pencil, Play, Repeat, Trash2 } from 'lucide-react'
import { useApp } from '../App'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { useOccurrences } from '../lib/useOcc'
import { addDays, dayKey, fmtTime, splitLength, startOfDay, sameRun } from '../lib/time'
import { supabase } from '../lib/supabase'
import { offState, offWindows } from '../lib/offtime'
import { AvatarStack, Modal, blockColor, useNow } from '../ui'
import type { Block, Occurrence } from '../lib/types'

const HOUR = 60 // px per hour
const H0 = 7 // calendar starts at 7 AM
const H1 = 23 // and ends at 11 PM
const SNAP = 15 // minutes

type EvDrag = {
  o: Occurrence
  mode: 'move' | 'resize'
  x0: number
  y0: number
  colW: number
  dMin: number // shift in minutes
  dDay: number // shift in days
  len: number // length in minutes
  active: boolean
  touch: boolean
}

type Drag = { day: number; anchor: number; a: number; b: number; moved: boolean } // a, b: minutes from midnight

export default function Calendar() {
  const now = useNow(30_000)
  const [span, setSpan] = useState<3 | 7>(() => (window.innerWidth < 900 ? 3 : 7))
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()))
  const [open, setOpen] = useState<Occurrence | null>(null)
  const { book, join } = useApp()
  const { attendance, profile, meId, profiles } = useData()
  const { peers } = usePresence()
  const myOff = offState(profile(meId) ?? null, now)
  const scroller = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const setD = (d: Drag | null) => {
    dragRef.current = d
    setDrag(d)
  }
  // Move and resize existing blocks, Google Calendar style.
  const [ev, setEv] = useState<EvDrag | null>(null)
  const evRef = useRef<EvDrag | null>(null)
  const pressTimer = useRef<number>(0)
  const justDragged = useRef(false)
  const setE = (d: EvDrag | null) => {
    evRef.current = d
    setEv(d)
  }
  const lenOf = (o: Occurrence) => Math.round((o.end - o.start) / 60_000)
  const startEv = (e: React.PointerEvent, o: Occurrence, mode: 'move' | 'resize') => {
    if (e.button !== 0) return
    e.stopPropagation()
    const col = (e.currentTarget as HTMLElement).closest('.cal-col') as HTMLElement
    const touch = e.pointerType === 'touch'
    const d: EvDrag = { o, mode, x0: e.clientX, y0: e.clientY, colW: col.getBoundingClientRect().width, dMin: 0, dDay: 0, len: lenOf(o), active: false, touch }
    setE(d)
    if (touch) {
      // press and hold to pick a block up on touch screens, so a normal swipe still scrolls
      window.clearTimeout(pressTimer.current)
      pressTimer.current = window.setTimeout(() => {
        if (evRef.current === d) {
          navigator.vibrate?.(15)
          setE({ ...d, active: true })
        }
      }, 320)
    }
  }
  useEffect(() => {
    if (!ev) return
    const move = (e: PointerEvent) => {
      const d = evRef.current
      if (!d) return
      const dx = e.clientX - d.x0
      const dy = e.clientY - d.y0
      if (!d.active) {
        if (d.touch) {
          if (Math.hypot(dx, dy) > 8) {
            window.clearTimeout(pressTimer.current)
            setE(null) // it was a scroll
          }
          return
        }
        if (Math.hypot(dx, dy) < 5) return
      }
      const snap = Math.round(((dy / HOUR) * 60) / SNAP) * SNAP
      if (d.mode === 'resize') setE({ ...d, active: true, len: Math.max(SNAP, lenOf(d.o) + snap) })
      else setE({ ...d, active: true, dMin: snap, dDay: Math.round(dx / d.colW) })
    }
    const stopScroll = (e: TouchEvent) => evRef.current?.active && e.preventDefault()
    const up = async () => {
      window.clearTimeout(pressTimer.current)
      const d = evRef.current
      if (!d) return
      if (!d.active) return setE(null)
      justDragged.current = true
      setTimeout(() => (justDragged.current = false), 50)
      const b = d.o.block
      if (d.mode === 'move' && !d.dMin && !d.dDay) return setE(null)
      if (d.mode === 'resize' && d.len === lenOf(d.o)) return setE(null)
      let patch: Partial<Block> = {}
      if (d.mode === 'move') {
        const shift = addDays(new Date(d.o.start), d.dDay).getTime() + d.dMin * 60_000 - d.o.start
        patch = { starts_at: new Date(new Date(b.starts_at).getTime() + shift).toISOString() }
      } else if (b.kind === 'chat') patch = splitLength(d.len)
      else if (b.rounds === 1) patch = { focus_min: Math.min(240, Math.max(5, d.len - b.break_min)) }
      else patch = { rounds: Math.min(8, Math.max(1, Math.round(d.len / (b.focus_min + b.break_min)))) }
      const { error } = await supabase.from('blocks').update(patch).eq('id', b.id)
      setE(null)
      if (error) alert(`Could not move it: ${error.message}`)
    }
    const cancel = (e: KeyboardEvent) => e.key === 'Escape' && setE(null)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('touchmove', stopScroll, { passive: false })
    window.addEventListener('keydown', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('touchmove', stopScroll)
      window.removeEventListener('keydown', cancel)
    }
  }, [ev !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  const minsAt = (col: HTMLElement, clientY: number, round: 'down' | 'up') => {
    const raw = H0 * 60 + ((clientY - col.getBoundingClientRect().top) / HOUR) * 60
    const q = round === 'down' ? Math.floor(raw / SNAP) : Math.ceil(raw / SNAP)
    return Math.min(H1 * 60, Math.max(H0 * 60, q * SNAP))
  }

  const days = useMemo(() => Array.from({ length: span }, (_, i) => addDays(anchor, i)), [anchor, span])
  const from = days[0].getTime()
  const to = addDays(days[days.length - 1], 1).getTime()
  const occ = useOccurrences(from, to)

  useEffect(() => {
    const h = new Date().getHours()
    scroller.current?.scrollTo({ top: Math.max(0, (Math.min(Math.max(h, H0), H1) - H0 - 1) * HOUR) })
  }, [])

  const people = (o: Occurrence) =>
    attendance.filter((a) => sameRun(a, o)).map((a) => profile(a.user_id))
  const liveHere = (o: Occurrence) => Object.values(peers).filter((p) => p.room === o.key)

  // Lay out overlapping blocks side by side within each day.
  const layout = (list: Occurrence[]) => {
    const lanes: number[] = []
    const placed = list.map((o) => {
      let lane = lanes.findIndex((end) => end <= o.start)
      if (lane === -1) lane = lanes.length
      lanes[lane] = o.end
      return { o, lane }
    })
    return placed.map((p) => {
      const overlapping = placed.filter((q) => q.o.start < p.o.end && q.o.end > p.o.start)
      const n = Math.max(...overlapping.map((q) => q.lane)) + 1
      return { ...p, n }
    })
  }

  const title =
    days[0].toLocaleDateString([], { month: 'short', day: 'numeric' }) +
    ' – ' +
    days[days.length - 1].toLocaleDateString([], { month: days[0].getMonth() === days[days.length - 1].getMonth() ? undefined : 'short', day: 'numeric' })

  return (
    <div className="cal-wrap card">
      <div className="cal-bar">
        <button className="icon-btn boxed" onClick={() => setAnchor(addDays(anchor, -span))} aria-label="Previous">
          <ChevronLeft size={18} />
        </button>
        <button className="btn soft sm" onClick={() => setAnchor(startOfDay(Date.now()))}>
          Today
        </button>
        <button className="icon-btn boxed" onClick={() => setAnchor(addDays(anchor, span))} aria-label="Next">
          <ChevronRight size={18} />
        </button>
        <h2>{title}</h2>
        <div className="seg right">
          <button className={`pill ${span === 3 ? 'on' : ''}`} onClick={() => setSpan(3)}>
            3 days
          </button>
          <button className={`pill ${span === 7 ? 'on' : ''}`} onClick={() => setSpan(7)}>
            Week
          </button>
        </div>
      </div>
      <div className="cal-head" style={{ gridTemplateColumns: `var(--cal-gutter) repeat(${span}, minmax(0,1fr))` }}>
        <span />
        {days.map((d) => {
          const isToday = dayKey(d) === dayKey(now)
          return (
            <div key={d.toISOString()} className="cal-day-h">
              <small>{d.toLocaleDateString([], { weekday: 'short' }).toUpperCase()}</small>
              <b className={isToday ? 'today' : ''}>{d.getDate()}</b>
            </div>
          )
        })}
      </div>
      <div className={`cal-body ${drag?.moved ? 'dragging' : ''} ${ev?.active ? (ev.mode === 'move' ? 'moving' : 'dragging') : ''}`} ref={scroller}>
        <div className="cal-grid" style={{ gridTemplateColumns: `var(--cal-gutter) repeat(${span}, minmax(0,1fr))`, height: (H1 - H0) * HOUR }}>
          <div className="cal-hours">
            {Array.from({ length: H1 - H0 + 1 }, (_, i) => i + H0).map((h) => (
              <span key={h} style={{ top: (h - H0) * HOUR }}>
                {h === H0 ? '' : new Date(2026, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const s = d.getTime()
            const vs = s + H0 * 3600_000 // visible window start
            const ve = s + H1 * 3600_000
            const list = occ.filter((o) => o.start < ve && o.end > vs)
            const pastH = Math.min((H1 - H0) * HOUR, Math.max(0, ((now - vs) / 3600_000) * HOUR))
            return (
              <div
                key={s}
                className="cal-col"
                onPointerDown={(ev) => {
                  if (ev.target !== ev.currentTarget || ev.button !== 0) return
                  const a = minsAt(ev.currentTarget, ev.clientY, 'down')
                  if (ev.pointerType !== 'touch') ev.currentTarget.setPointerCapture(ev.pointerId)
                  setD({ day: s, anchor: a, a, b: a + SNAP, moved: false })
                }}
                onPointerMove={(ev) => {
                  const d = dragRef.current
                  if (!d || d.day !== s) return
                  const m = minsAt(ev.currentTarget, ev.clientY, 'down')
                  // dragging down extends the end edge, dragging up pulls the start edge
                  const down = m >= d.anchor
                  setD({
                    ...d,
                    a: down ? d.anchor : m,
                    b: down ? Math.min(H1 * 60, m + SNAP) : d.anchor + SNAP,
                    moved: d.moved || m !== d.anchor,
                  })
                }}
                onPointerUp={() => {
                  const d = dragRef.current
                  setD(null)
                  if (!d || d.day !== s) return
                  const lo = Math.min(d.a, d.b)
                  const hi = Math.max(d.a, d.b)
                  const at = new Date(s + lo * 60_000)
                  if (s + hi * 60_000 < now - 30 * 60_000) return
                  if (!d.moved) return book({ starts_at: at.toISOString() }) // plain click keeps the default length
                  book({ starts_at: at.toISOString(), ...splitLength(hi - lo) })
                }}
                onPointerCancel={() => setD(null)}
                onKeyDown={(ev) => ev.key === 'Escape' && setD(null)}
              >
                {profiles.flatMap((pr) =>
                  offWindows(pr, vs, ve).map((w, i) => {
                    const top = Math.max(0, ((w.a - vs) / 3600_000) * HOUR)
                    const bottom = Math.min((H1 - H0) * HOUR, ((w.b - vs) / 3600_000) * HOUR)
                    if (bottom <= top) return null
                    return (
                      <div
                        key={`${pr.id}${i}`}
                        className={`cal-off ${pr.id === meId ? 'me' : 'them'}`}
                        style={{ top, height: bottom - top, ['--who' as string]: pr.color }}
                        title={`${pr.id === meId ? 'Your' : pr.name.split(' ')[0] + '’s'} off time${pr.off_note ? ` · ${pr.off_note}` : ''}`}
                      >
                        <span>{pr.id === meId ? 'Off time' : `${pr.name.split(' ')[0]} off`}</span>
                      </div>
                    )
                  }),
                )}
                {ev?.active &&
                  (() => {
                    const ns = ev.mode === 'move' ? addDays(new Date(ev.o.start), ev.dDay).getTime() + ev.dMin * 60_000 : ev.o.start
                    const ds = startOfDay(ns).getTime()
                    if (ds !== s) return null
                    const c = blockColor(ev.o.block.color)
                    return (
                      <div
                        className="cal-ev cal-ev-ghost"
                        style={{ top: ((ns - vs) / 3600_000) * HOUR, height: Math.max(24, (ev.len / 60) * HOUR - 3), left: 3, right: 3, background: c.bg, borderColor: c.edge, color: c.ink }}
                      >
                        <span className="ev-time">
                          {fmtTime(ns)} – {fmtTime(ns + ev.len * 60_000)}
                        </span>
                        <span className="ev-title">{ev.o.block.title}</span>
                      </div>
                    )
                  })()}
                {drag && drag.day === s && drag.moved && (
                  <div
                    className="cal-ghost"
                    style={{
                      top: ((Math.min(drag.a, drag.b) - H0 * 60) / 60) * HOUR,
                      height: ((Math.abs(drag.b - drag.a)) / 60) * HOUR - 2,
                    }}
                  >
                    <b>
                      {fmtTime(s + Math.min(drag.a, drag.b) * 60_000)} – {fmtTime(s + Math.max(drag.a, drag.b) * 60_000)}
                    </b>
                    <span>{Math.abs(drag.b - drag.a)} min</span>
                  </div>
                )}
                {pastH > 0 && <div className="cal-past" style={{ height: pastH }} />}
                {now >= vs && now < ve && (
                  <div className="cal-now" style={{ top: ((now - vs) / 3600_000) * HOUR }}>
                    <i />
                  </div>
                )}
                {layout(list).map(({ o, lane, n }) => {
                  const top = ((Math.max(o.start, vs) - vs) / 3600_000) * HOUR
                  const h = Math.max(28, ((Math.min(o.end, ve) - Math.max(o.start, vs)) / 3600_000) * HOUR - 3)
                  const c = blockColor(o.block.color)
                  const ppl = people(o)
                  const live = liveHere(o)
                  const happening = o.start <= now && o.end > now
                  return (
                    <button
                      key={o.key}
                      className={`cal-ev ${o.block.kind === 'break' ? 'break' : ''} ${happening ? 'happening' : ''} ${o.end < now ? 'past' : ''} ${ev?.o.key === o.key && ev.active ? 'lifted' : ''}`}
                      onPointerDown={(e) => startEv(e, o, 'move')}
                      onContextMenu={(e) => ev && e.preventDefault()}
                      style={{
                        top,
                        height: h,
                        left: `calc(${(lane / n) * 100}% + 3px)`,
                        width: `calc(${100 / n}% - 6px)`,
                        background: c.bg,
                        borderColor: c.edge,
                        color: c.ink,
                      }}
                      onClick={() => !justDragged.current && setOpen(o)}
                      title="Drag to move, drag the bottom edge to change length"
                    >
                      <span className="ev-time">
                        {fmtTime(o.start)} {o.block.kind === 'chat' && <MessageCircle size={11} />}{o.block.kind === 'break' && <Coffee size={11} />}
                        {o.block.repeat !== 'none' && <Repeat size={11} />}
                      </span>
                      {h > 40 && <span className="ev-title">{o.block.title}</span>}
                      {h > 64 && o.block.kind !== 'break' && (ppl.length > 0 ? <AvatarStack people={ppl} size={20} max={3} /> : <span className="ev-empty">open seat</span>)}
                      {live.length > 0 && <span className="ev-live">{live.length} live</span>}
                      <span className="ev-resize" onPointerDown={(e) => startEv(e, o, 'resize')} aria-hidden />
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      {open && (
        <Modal title={open.block.title} onClose={() => setOpen(null)}>
          <div className="ev-detail">
            <p>
              <b>{new Date(open.start).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</b>
              <br />
              {fmtTime(open.start)} to {fmtTime(open.end)} · {open.block.kind === 'break' ? `Break, ${open.block.rounds * open.block.focus_min} min` : open.block.kind === 'chat' ? `Chat block, ${open.block.rounds * open.block.focus_min} min, mics open` : `${open.block.rounds} round${open.block.rounds > 1 ? 's' : ''} of ${open.block.focus_min} min focus + ${open.block.break_min} min break`}
            </p>
            {open.block.repeat !== 'none' && <p className="muted">Repeats {open.block.repeat === 'daily' ? 'every day' : 'on weekdays'}</p>}
            {open.block.notes && <p className="notes">{open.block.notes}</p>}
            <p className="muted">Booked by {profile(open.block.host)?.name ?? 'a teammate'}</p>
            {open.block.kind !== 'break' && (
              <div className="row">
                <AvatarStack people={people(open)} size={30} />
                <span className="muted">{people(open).length ? 'joined' : 'Nobody joined yet'}</span>
              </div>
            )}
            <div className="row end">
              {open.block.host === meId && (
                <button
                  className="btn soft danger"
                  onClick={async () => {
                    await supabase.from('blocks').delete().eq('id', open.block.id)
                    setOpen(null)
                  }}
                >
                  <Trash2 size={16} /> Delete{open.block.repeat !== 'none' ? ' series' : ''}
                </button>
              )}
              <EditBtn occ={open} close={() => setOpen(null)} />
              {open.end > now && open.block.kind !== 'break' && (
                <button
                  className="btn primary"
                  disabled={myOff.active}
                  onClick={() => {
                    join(open)
                    setOpen(null)
                  }}
                >
                  <Play size={16} /> {myOff.active ? 'Off time' : open.start <= now ? 'Join now' : 'Join this block'}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function EditBtn({ occ, close }: { occ: Occurrence; close: () => void }) {
  const { edit } = useApp()
  return (
    <button
      className="btn soft"
      onClick={() => {
        edit(occ.block)
        close()
      }}
    >
      <Pencil size={16} /> Edit
    </button>
  )
}
