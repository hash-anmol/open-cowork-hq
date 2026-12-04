import { useEffect, useRef, useState } from 'react'
import { Pause, X } from 'lucide-react'
import { EMOJIS, PRESETS, sinceLabel, type RoomStatus } from '../lib/roomstatus'

/** The small pill showing someone's room status. */
export function StatusChip({ s, now, className = '' }: { s: RoomStatus; now: number; className?: string }) {
  return (
    <span className={`rstat ${s.pause ? 'paused' : ''} ${className}`} title={s.pause ? 'Their timer is paused' : undefined}>
      <span aria-hidden>{s.emoji}</span> <b>{s.text}</b>
      <small>{sinceLabel(now - s.since)}</small>
    </span>
  )
}

/** Pick a status for the room: a preset, or your own words (optionally pausing the work timer). */
export function StatusMenu({ current, onPick, onClose }: { current: RoomStatus | null; onPick: (s: RoomStatus | null) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [emoji, setEmoji] = useState('💬')
  const [text, setText] = useState('')
  const [pause, setPause] = useState(true)

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-status-btn]')) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [onClose])

  const pick = (s: Omit<RoomStatus, 'since'>) => {
    onPick({ ...s, since: Date.now() })
    onClose()
  }
  const custom = text.trim()

  return (
    <div className="status-menu" ref={box} role="dialog" aria-label="Set your status">
      <div className="status-head">
        <b>What are you up to?</b>
        <button className="icon-btn sm" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <div className="status-list">
        {PRESETS.map((p) => (
          <button key={p.text} className={`status-opt ${current?.text === p.text ? 'on' : ''}`} onClick={() => pick(p)}>
            <span className="se">{p.emoji}</span>
            <span className="st">{p.text}</span>
            {p.pause && (
              <span className="sp" title="Pauses your timer" aria-label="pauses your timer">
                <Pause size={11} />
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="muted small sp-key">
        <Pause size={11} /> means your work timer pauses until you are back.
      </p>
      <form
        className="status-custom"
        onSubmit={(e) => {
          e.preventDefault()
          if (custom) pick({ emoji, text: custom.slice(0, 40), pause })
        }}
      >
        <span className="muted small">Or say it your way</span>
        <div className="status-emojis">
          {EMOJIS.map((e) => (
            <button type="button" key={e} className={e === emoji ? 'on' : ''} onClick={() => setEmoji(e)} aria-label={`Use ${e}`}>
              {e}
            </button>
          ))}
        </div>
        <div className="status-input">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={40} placeholder="e.g. Picking up lunch" aria-label="Custom status" />
          <button className="btn primary sm" disabled={!custom}>
            Set
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={pause} onChange={(e) => setPause(e.target.checked)} /> Pause my work timer
        </label>
      </form>
      {current && (
        <button className="btn soft sm status-clear" onClick={() => { onPick(null); onClose() }}>
          Clear status{current.pause ? ' and resume timer' : ''}
        </button>
      )}
    </div>
  )
}
