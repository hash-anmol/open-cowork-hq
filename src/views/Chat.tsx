import { useEffect, useRef, useState } from 'react'
import { Lightbulb, ListPlus, Send, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { Avatar, useToast } from '../ui'
import { XP } from '../lib/game'
import { fmtTime, today } from '../lib/time'

const QUICK = ['On it', 'Done!', 'Break in 5?', 'Blocked, need you', 'Nice work']

export default function Chat({ onClose, compact }: { onClose?: () => void; compact?: boolean }) {
  const { messages, meId, profile, profiles, act } = useData()
  const toast = useToast()
  const { peers, setPresence } = usePresence()
  const [text, setText] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [saved, setSaved] = useState<Record<string, true>>(() => {
    try { return JSON.parse(localStorage.getItem('hq-chat-saved') || '{}') } catch { return {} }
  })
  const mark = (k: string) =>
    setSaved((o) => {
      const n = { ...o, [k]: true as const }
      try { localStorage.setItem('hq-chat-saved', JSON.stringify(n)) } catch { /* ignore */ }
      return n
    })
  const list = useRef<HTMLDivElement>(null)
  const typingTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

  const send = async (body: string) => {
    const b = body.trim()
    if (!b) return
    setText('')
    setPresence({ typing: false })
    await supabase.from('messages').insert({ user_id: meId, body: b })
  }
  const addTask = async (body: string) => {
    const b = body.trim()
    if (!b) return
    const { error } = await supabase.from('tasks').insert({ title: b.slice(0, 140), owner: meId, day: today(), created_by: meId })
    if (error) return toast({ title: 'Could not add task', body: error.message, tone: 'info' })
    toast({ title: 'Added to your tasks today', body: b.slice(0, 80), tone: 'xp' })
  }
  const addIdea = async (body: string) => {
    const b = body.trim()
    if (!b) return
    const { error } = await supabase.from('ideas').insert({ body: b, created_by: meId, votes: [meId] })
    if (error) return toast({ title: 'Could not save idea', body: error.message, tone: 'info' })
    act('idea', `dropped an idea: “${b.slice(0, 60)}”`, XP.idea)
    toast({ title: 'Dropped in the idea inbox', body: b.slice(0, 80), tone: 'xp' })
  }
  const onType = (v: string) => {
    setText(v)
    setPresence({ typing: true })
    clearTimeout(typingTimer.current)
    typingTimer.current = window.setTimeout(() => setPresence({ typing: false }), 2500)
  }

  const typers = profiles.filter((p) => p.id !== meId && peers[p.id]?.typing)

  return (
    <div className={`chat ${compact ? 'compact' : ''}`}>
      {!compact && (
        <header className="chat-head">
          <h3>Team chat</h3>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close chat">
              <X size={18} />
            </button>
          )}
        </header>
      )}
      <div className="msgs" ref={list}>
        {messages.length === 0 && <p className="muted center pad">Say hi. The office is quiet.</p>}
        {messages.map((m, i) => {
          const mine = m.user_id === meId
          const prev = messages[i - 1]
          const grouped = prev && prev.user_id === m.user_id && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 180_000
          const p = profile(m.user_id)
          return (
            <div key={m.id} className={`msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}`}>
              {!mine && !grouped && <Avatar p={p} size={28} />}
              <div>
                {!grouped && (
                  <span className="msg-meta">
                    {mine ? 'You' : p?.name} · {fmtTime(m.created_at)}
                  </span>
                )}
                <p
                  className={`bubble tappable ${open === m.id ? 'sel' : ''}`}
                  onClick={() => setOpen(open === m.id ? null : m.id)}
                  onContextMenu={(e) => { e.preventDefault(); setOpen(m.id) }}
                >
                  {m.body}
                </p>
                {open === m.id && (
                  <span className="msg-actions">
                    <button
                      className="msg-act"
                      disabled={!!saved[`t${m.id}`]}
                      onClick={async () => { mark(`t${m.id}`); await addTask(m.body); setOpen(null) }}
                    >
                      <ListPlus size={12} /> {saved[`t${m.id}`] ? 'Task added' : 'Make task'}
                    </button>
                    <button
                      className="msg-act"
                      disabled={!!saved[`i${m.id}`]}
                      onClick={async () => { mark(`i${m.id}`); await addIdea(m.body); setOpen(null) }}
                    >
                      <Lightbulb size={12} /> {saved[`i${m.id}`] ? 'Idea saved' : 'Save idea'}
                    </button>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {typers.length > 0 && (
        <p className="typing">
          <span className="dots"><i /><i /><i /></span> {typers.map((p) => p.name.split(' ')[0]).join(', ')} typing
        </p>
      )}
      <div className="quick">
        {QUICK.map((q) => (
          <button key={q} className="pill" onClick={() => send(q)}>
            {q}
          </button>
        ))}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <input value={text} onChange={(e) => onType(e.target.value)} placeholder="Message, or type a task or idea" aria-label="Message" />
        <button
          type="button"
          className="btn soft sq"
          aria-label="Add as task"
          title="Add as a task for today"
          disabled={!text.trim()}
          onClick={() => {
            addTask(text)
            setText('')
          }}
        >
          <ListPlus size={18} />
        </button>
        <button
          type="button"
          className="btn soft sq"
          aria-label="Drop as idea"
          title="Drop in the idea inbox"
          disabled={!text.trim()}
          onClick={() => {
            addIdea(text)
            setText('')
          }}
        >
          <Lightbulb size={18} />
        </button>
        <button className="btn primary sq" aria-label="Send" disabled={!text.trim()}>
          <Send size={18} />
        </button>
      </form>
    </div>
  )
}
