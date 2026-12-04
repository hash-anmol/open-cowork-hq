import { useMemo, useState } from 'react'
import { ArrowUp, CheckSquare, Clock, ListPlus, Pin, Plus, Search, Send, Trash2, Undo2 } from 'lucide-react'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { XP } from '../lib/game'
import { Avatar, Empty } from '../ui'
import { ago, today } from '../lib/time'
import { checkCounts, plainLine, toggleCheck } from '../lib/md'
import NoteEditor, { Md } from './NoteEditor'
import type { Idea } from '../lib/types'

const TABS: { id: Idea['status']; label: string }[] = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'later', label: 'Parked' },
  { id: 'task', label: 'Became tasks' },
  { id: 'dropped', label: 'Dropped' },
]

export default function Ideas() {
  const { ideas, meId, profile, act, upsertLocal } = useData()
  const [tab, setTab] = useState<Idea['status']>('inbox')
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | 'new' | null>(null)

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setText('')
    const { data } = await supabase.from('ideas').insert({ body, created_by: meId, votes: [meId], updated_by: meId }).select().single()
    if (data) upsertLocal('ideas', data as Idea)
    act('idea', `dropped an idea: “${plainLine(body, 60)}”`, XP.idea)
  }
  const patch = async (i: Idea, fields: Partial<Idea>) => {
    const { data } = await supabase.from('ideas').update(fields).eq('id', i.id).select().single()
    if (data) upsertLocal('ideas', data as Idea)
  }
  const vote = (i: Idea) => patch(i, { votes: i.votes.includes(meId) ? i.votes.filter((v) => v !== meId) : [...i.votes, meId] })
  const setStatus = (i: Idea, status: Idea['status']) => patch(i, { status })
  const toTask = async (i: Idea) => {
    await supabase.from('tasks').insert({ title: (i.title?.trim() || plainLine(i.body)).slice(0, 140) || 'Idea', owner: meId, day: today(), created_by: meId, notes: i.body.trim().slice(0, 4000) || null })
    await setStatus(i, 'task')
  }
  const tick = (i: Idea, n: number) => patch(i, { body: toggleCheck(i.body, n), updated_by: meId, updated_at: new Date().toISOString() })

  const needle = q.trim().toLowerCase()
  const list = useMemo(
    () =>
      ideas
        .filter((i) => i.status === tab && (!needle || `${i.title ?? ''}\n${i.body}`.toLowerCase().includes(needle)))
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.votes.length - a.votes.length || (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)),
    [ideas, tab, needle],
  )

  return (
    <div className="ideas">
      <form className="idea-input card" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Drop an idea before it escapes. Sort it out on Monday." aria-label="New idea" />
        <button className="btn primary" disabled={!text.trim()}>
          <Send size={16} /> Drop it
        </button>
        <button type="button" className="btn soft" onClick={() => setEditing('new')} title="Write a longer note with formatting and images">
          <Plus size={16} /> Note
        </button>
      </form>
      <div className="idea-bar">
        <div className="seg">
          {TABS.map((t) => (
            <button key={t.id} className={`pill ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
              {t.label} <span className="count">{ideas.filter((i) => i.status === t.id).length}</span>
            </button>
          ))}
        </div>
        <label className="idea-search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" />
        </label>
      </div>
      {list.length === 0 ? (
        <Empty
          title={needle ? 'No notes match' : tab === 'inbox' ? 'Inbox zero' : 'Nothing here'}
          hint={needle ? undefined : tab === 'inbox' ? 'New ideas land here. Click a note to edit it, vote, then turn the best into tasks.' : undefined}
        />
      ) : (
        <div className="idea-grid">
          {list.map((i, n) => {
            const cc = checkCounts(i.body)
            return (
              <div
                key={i.id}
                className={`idea-card c-${i.color ?? 'amber'}`}
                style={{ ['--tilt' as string]: `${((n % 5) - 2) * 0.4}deg` }}
                role="button"
                tabIndex={0}
                aria-label={`Edit note: ${i.title || plainLine(i.body, 40)}`}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a, button, input')) return
                  setEditing(i.id)
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setEditing(i.id)}
              >
                {i.pinned && <Pin size={14} className="idea-pin" aria-label="Pinned" />}
                {i.title && <h4 className="idea-title">{i.title}</h4>}
                <div className="idea-body">
                  <Md src={i.body} onToggle={(k) => tick(i, k)} />
                </div>
                <footer>
                  <Avatar p={profile(i.created_by)} size={22} />
                  <small className="muted">{ago(i.updated_at ?? i.created_at)}</small>
                  {cc.total > 0 && (
                    <small className="idea-checks">
                      <CheckSquare size={12} /> {cc.done}/{cc.total}
                    </small>
                  )}
                  <button className={`vote ${i.votes.includes(meId) ? 'on' : ''}`} onClick={() => vote(i)} aria-label="Upvote">
                    <ArrowUp size={14} /> {i.votes.length}
                  </button>
                </footer>
                <div className="idea-actions">
                  {tab === 'inbox' ? (
                    <>
                      <button className="btn soft sm" onClick={() => toTask(i)}>
                        <ListPlus size={14} /> Make task
                      </button>
                      <button className="icon-btn" title="Park for later" aria-label="Park" onClick={() => setStatus(i, 'later')}>
                        <Clock size={15} />
                      </button>
                      <button className="icon-btn" title="Drop" aria-label="Drop" onClick={() => setStatus(i, 'dropped')}>
                        <Trash2 size={15} />
                      </button>
                    </>
                  ) : (
                    <button className="btn soft sm" onClick={() => setStatus(i, 'inbox')}>
                      <Undo2 size={14} /> Back to inbox
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {editing && <NoteEditor key={editing} id={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
