import { useState } from 'react'
import { offState } from '../lib/offtime'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { Coffee, MessageCircle, Moon, Target } from 'lucide-react'
import { splitLength } from '../lib/time'
import { COLORS, Modal } from '../ui'
import type { Block, Repeat } from '../lib/types'

const PRESETS = [
  { label: 'Classic 50/10', focus: 50, brk: 10 },
  { label: 'Pomodoro 25/5', focus: 25, brk: 5 },
  { label: 'Deep 90/15', focus: 90, brk: 15 },
  { label: 'Sprint 15/3', focus: 15, brk: 3 },
]

const toLocalInput = (d: Date) => {
  const off = d.getTimezoneOffset() * 60_000
  return new Date(d.getTime() - off).toISOString().slice(0, 16)
}

type Kind = 'focus' | 'chat' | 'break'
const BREAKS = [
  { label: 'Lunch', min: 45 },
  { label: 'Coffee', min: 15 },
  { label: 'Walk', min: 30 },
  { label: 'Dinner', min: 60 },
  { label: 'Nap', min: 20 },
]
const DEFAULT_COLOR: Record<Kind, string> = { focus: 'yellow', chat: 'pink', break: 'mint' }

export default function BlockModal({ prefill, block, onClose }: { prefill?: Partial<Block>; block?: Block; onClose: () => void }) {
  const { meId, act, profiles } = useData()
  const base = block ?? prefill ?? {}
  const startDefault = (() => {
    if (base.starts_at) return new Date(base.starts_at)
    const d = new Date()
    d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
    return d
  })()
  const [title, setTitle] = useState(base.title ?? '')
  const [notes, setNotes] = useState(base.notes ?? '')
  const [start, setStart] = useState(toLocalInput(startDefault))
  const [focus, setFocus] = useState(base.focus_min ?? 50)
  const [brk, setBrk] = useState(base.break_min ?? 10)
  const [rounds, setRounds] = useState(base.rounds ?? 1)
  const [repeat, setRepeat] = useState<Repeat>(base.repeat ?? 'none')
  const [kind, setKind] = useState<Kind>(base.kind ?? 'focus')
  const [len, setLen] = useState(() => {
    const n = (base.rounds ?? 1) * ((base.focus_min ?? 50) + (base.break_min ?? 10))
    return base.kind === 'chat' || base.kind === 'break' ? (base.rounds ?? 1) * (base.focus_min ?? 30) : Math.min(480, n)
  })
  const [color, setColor] = useState(base.color ?? DEFAULT_COLOR[base.kind ?? 'focus'])
  const pickKind = (k: Kind) => {
    if (k === kind) return
    if (kind === 'focus') setLen(Math.min(480, Math.max(15, rounds * (focus + brk))))
    if (k === 'break' && kind !== 'break') setLen(45)
    if (k === 'focus') {
      const s = splitLength(len)
      setFocus(Math.min(240, s.focus_min * s.rounds))
      setBrk(10)
      setRounds(1)
    }
    if (color === DEFAULT_COLOR[kind]) setColor(DEFAULT_COLOR[k])
    setKind(k)
  }

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const total = kind === 'focus' ? rounds * (focus + brk) : len

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const row = {
      title: title.trim() || (kind === 'chat' ? 'Catch up' : kind === 'break' ? 'Break' : 'Deep work'),
      notes: notes.trim() || null,
      starts_at: new Date(start).toISOString(),
      ...(kind !== 'focus' ? splitLength(len) : { focus_min: focus, break_min: brk, rounds }),
      kind,
      repeat,
      color,
    }
    const r = block
      ? await supabase.from('blocks').update(row).eq('id', block.id)
      : await supabase.from('blocks').insert({ ...row, host: meId })
    setBusy(false)
    if (r.error) return setErr(r.error.message)
    if (!block) act('book', `booked “${row.title}” for ${new Date(row.starts_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`)
    onClose()
  }

  return (
    <Modal title={block ? 'Edit block' : 'Book a block'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="kind-pick" role="radiogroup" aria-label="Block type">
          <button type="button" role="radio" aria-checked={kind === 'focus'} className={`kind ${kind === 'focus' ? 'on' : ''}`} onClick={() => pickKind('focus')}>
            <Target size={20} />
            <b>Focus block</b>
            <small>Timer rounds, mics locked while you work</small>
          </button>
          <button type="button" role="radio" aria-checked={kind === 'chat'} className={`kind ${kind === 'chat' ? 'on chat' : ''}`} onClick={() => pickKind('chat')}>
            <MessageCircle size={20} />
            <b>Chat block</b>
            <small>Mics open the whole time, just talk</small>
          </button>
          <button type="button" role="radio" aria-checked={kind === 'break'} className={`kind ${kind === 'break' ? 'on brk' : ''}`} onClick={() => pickKind('break')}>
            <Coffee size={20} />
            <b>Break</b>
            <small>Lunch, a walk, time off. Not a room</small>
          </button>
        </div>
        <label>
          What is this block for?
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'chat' ? 'Weekly sync, brainstorm, catch up...' : kind === 'break' ? 'Lunch, coffee, walk...' : 'Outreach sprint, product build, content...'} />
        </label>
        <label>
          Starts
          <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>
        {kind === 'focus' ? (
          <>
        <div className="presets">
          {PRESETS.map((p) => (
            <button
              type="button"
              key={p.label}
              className={`pill ${focus === p.focus && brk === p.brk ? 'on' : ''}`}
              onClick={() => {
                setFocus(p.focus)
                setBrk(p.brk)
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="grid3">
          <label>
            Focus (min)
            <input type="number" min={5} max={240} value={focus} onChange={(e) => setFocus(Number(e.target.value))} />
          </label>
          <label>
            Break (min)
            <input type="number" min={0} max={60} value={brk} onChange={(e) => setBrk(Number(e.target.value))} />
          </label>
          <label>
            Rounds
            <input type="number" min={1} max={8} value={rounds} onChange={(e) => setRounds(Number(e.target.value))} />
          </label>
        </div>
          </>
        ) : (
          <>
            <div className="presets">
              {kind === 'break' && (
                <>
                  {BREAKS.map((b) => (
                    <button
                      type="button"
                      key={b.label}
                      className={`pill ${title === b.label ? 'on' : ''}`}
                      onClick={() => {
                        setTitle(b.label)
                        setLen(b.min)
                      }}
                    >
                      {b.label}
                    </button>
                  ))}
                </>
              )}
              {kind !== 'break' && [15, 30, 45, 60, 90].map((m) => (
                <button type="button" key={m} className={`pill ${len === m ? 'on' : ''}`} onClick={() => setLen(m)}>
                  {m} min
                </button>
              ))}
            </div>
            <label>
              Length (min)
              <input type="number" min={15} max={480} step={5} value={len} onChange={(e) => setLen(Math.min(480, Math.max(5, Number(e.target.value))))} />
            </label>
          </>
        )}
        <p className="muted small">
          Total {Math.floor(total / 60) ? `${Math.floor(total / 60)} h ` : ''}
          {total % 60 ? `${total % 60} min` : ''}. {kind === 'break' ? 'Shows on the calendar so you both know when the other is away. Not counted as work time.' : kind === 'chat' ? 'Mics stay open the whole time and it will not count as work time.' : 'Mics stay locked during focus and open on breaks.'}
        </p>
        <label>
          Repeat
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
            <option value="none">Just once</option>
            <option value="weekdays">Every weekday</option>
            <option value="daily">Every day</option>
          </select>
        </label>
        <div className="swatches" role="radiogroup" aria-label="Colour">
          {Object.entries(COLORS).map(([k, c]) => (
            <button
              type="button"
              key={k}
              role="radio"
              aria-checked={color === k}
              aria-label={c.label}
              className={`swatch ${color === k ? 'on' : ''}`}
              style={{ background: c.bg, borderColor: c.edge }}
              onClick={() => setColor(k)}
            />
          ))}
        </div>
        <label>
          Notes (optional)
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Agenda, links, what done looks like" />
        </label>
        {err && <p className="error">{err}</p>}
        {kind !== 'break' &&
          (() => {
            const at = new Date(start).getTime()
            if (!Number.isFinite(at)) return null
            const clash = profiles.filter((pr) => offState(pr, at).active)
            if (!clash.length) return null
            return (
              <p className="off-warn" role="status">
                <Moon size={15} />
                {clash.map((pr) => (pr.id === meId ? 'You are' : `${pr.name.split(' ')[0]} is`)).join(' and ')} in off time then, so {clash.length > 1 ? 'neither can' : clash[0].id === meId ? 'you can’t' : 'they can’t'} join.
                Pick another time.
              </p>
            )
          })()}
        <div className="row end">
          <button type="button" className="btn soft" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            {block ? 'Save changes' : 'Book it'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
