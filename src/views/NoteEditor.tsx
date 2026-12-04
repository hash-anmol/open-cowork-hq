import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bold, CheckSquare, Code, Heading2, ImagePlus, Italic, Link2, List, ListOrdered, ListPlus, Pin, PinOff, Quote, Strikethrough, Trash2, X,
} from 'lucide-react'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { XP } from '../lib/game'
import { renderMd, toggleCheck, plainLine } from '../lib/md'
import { isImage, uploadNoteImage } from '../lib/noteimg'
import { today } from '../lib/time'
import { Avatar, useToast } from '../ui'
import type { Idea } from '../lib/types'

export const NOTE_COLORS = ['amber', 'pink', 'blue', 'green', 'violet', 'stone'] as const
type View = 'write' | 'split' | 'preview'
type Edit = { value: string; a: number; b: number }

/** Markdown preview. Task checkboxes are live: onToggle gets the index of the box that was clicked. */
export function Md({ src, onToggle, className = '' }: { src: string; onToggle?: (i: number) => void; className?: string }) {
  const html = useMemo(() => renderMd(src), [src])
  return (
    <div
      className={`md ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const t = e.target as HTMLElement
        if (t instanceof HTMLInputElement && t.dataset.check !== undefined) {
          e.stopPropagation()
          onToggle?.(Number(t.dataset.check))
        }
      }}
      onChange={(e) => e.stopPropagation()}
    />
  )
}

const LIST = /^(\s*)((?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/

export default function NoteEditor({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { ideas, meId, profile, act, upsertLocal, removeLocal } = useData()
  const toast = useToast()
  const row = id ? ideas.find((i) => i.id === id) : undefined
  const [rowId, setRowId] = useState<string | null>(id)
  const [title, setTitle] = useState(row?.title ?? '')
  const [body, setBody] = useState(row?.body ?? '')
  const [color, setColor] = useState(row?.color ?? 'amber')
  const [pinned, setPinned] = useState(!!row?.pinned)
  const [view, setView] = useState<View>(() => (window.innerWidth >= 960 ? 'split' : 'write'))
  const [state, setState] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved')
  const [uploading, setUploading] = useState(0)
  const [drag, setDrag] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  const sel = useRef<{ a: number; b: number } | null>(null)
  const dirty = useRef(false)
  const creating = useRef<Promise<string | null> | null>(null)
  const latest = useRef({ title, body, color, pinned })
  latest.current = { title, body, color, pinned }
  const seenAt = useRef(row?.updated_at ?? row?.created_at ?? '')
  const author = profile(row?.created_by ?? meId)

  // Save: the row is created on the first real change, so opening and closing an empty note leaves nothing behind.
  const save = useCallback(async () => {
    const v = latest.current
    if (!v.body.trim() && !v.title.trim() && !rowId && !creating.current) return
    setState('saving')
    const fields = { title: v.title.trim() || null, body: v.body, color: v.color, pinned: v.pinned, updated_by: meId, updated_at: new Date().toISOString() }
    if (!rowId) {
      creating.current ??= (async () => {
        const { data, error } = await supabase.from('ideas').insert({ ...fields, created_by: meId, votes: [meId] }).select().single()
        if (error || !data) return null
        upsertLocal('ideas', data as Idea)
        act('idea', `wrote an idea: “${(v.title.trim() || plainLine(v.body, 60)).slice(0, 60)}”`, XP.idea)
        seenAt.current = (data as Idea).updated_at ?? ''
        return (data as Idea).id
      })()
      const newId = await creating.current
      creating.current = null
      if (!newId) return setState('error')
      setRowId(newId)
      dirty.current = JSON.stringify(latest.current) !== JSON.stringify(v)
      return setState(dirty.current ? 'dirty' : 'saved')
    }
    const { data, error } = await supabase.from('ideas').update(fields).eq('id', rowId).select().single()
    if (error || !data) return setState('error')
    seenAt.current = (data as Idea).updated_at ?? ''
    upsertLocal('ideas', data as Idea)
    dirty.current = JSON.stringify(latest.current) !== JSON.stringify(v)
    setState(dirty.current ? 'dirty' : 'saved')
  }, [rowId, meId, upsertLocal, act])

  const change = () => {
    dirty.current = true
    setState('dirty')
  }
  useEffect(() => {
    if (!dirty.current) return
    const t = setTimeout(save, 700)
    return () => clearTimeout(t)
  }, [title, body, color, pinned, save])

  // A teammate edited this note while it is open and I have nothing unsaved: show their version.
  useEffect(() => {
    if (!row || dirty.current) return
    const at = row.updated_at ?? row.created_at
    if (at === seenAt.current) return
    seenAt.current = at
    setTitle(row.title ?? '')
    setBody(row.body)
    setColor(row.color ?? 'amber')
    setPinned(!!row.pinned)
  }, [row])

  const close = async () => {
    if (dirty.current) await save()
    onClose()
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && void close()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  /* ---- editing helpers ---- */
  const apply = (fn: (v: string, a: number, b: number) => Edit) => {
    const el = ta.current
    if (!el) return
    const r = fn(el.value, el.selectionStart, el.selectionEnd)
    sel.current = { a: r.a, b: r.b }
    setBody(r.value)
    change()
  }
  useLayoutEffect(() => {
    const el = ta.current
    if (el && sel.current) {
      el.focus()
      el.setSelectionRange(sel.current.a, sel.current.b)
      sel.current = null
    }
  }, [body])

  const wrap = (l: string, r = l, ph = 'text') =>
    apply((v, a, b) => {
      const mid = v.slice(a, b) || ph
      const already = v.slice(a - l.length, a) === l && v.slice(b, b + r.length) === r
      if (already) return { value: v.slice(0, a - l.length) + v.slice(a, b) + v.slice(b + r.length), a: a - l.length, b: b - l.length }
      return { value: v.slice(0, a) + l + mid + r + v.slice(b), a: a + l.length, b: a + l.length + mid.length }
    })
  const lines = (fn: (line: string, i: number) => string) =>
    apply((v, a, b) => {
      const s = v.lastIndexOf('\n', a - 1) + 1
      let e = v.indexOf('\n', b)
      if (e < 0) e = v.length
      const out = v.slice(s, e).split('\n').map(fn).join('\n')
      return { value: v.slice(0, s) + out + v.slice(e), a: s, b: s + out.length }
    })
  const prefix = (p: string) => {
    const el = ta.current
    const chunk = el ? el.value.slice(el.value.lastIndexOf('\n', el.selectionStart - 1) + 1, el.value.indexOf('\n', el.selectionEnd) < 0 ? undefined : el.value.indexOf('\n', el.selectionEnd)) : ''
    const all = chunk.split('\n').every((l) => l.startsWith(p))
    lines((l, i) => (all ? l.slice(p.length) : p === '1. ' ? `${i + 1}. ${l.replace(/^\d+\.\s+/, '')}` : p + l))
  }
  const link = () =>
    apply((v, a, b) => {
      const text = v.slice(a, b) || 'link text'
      const ins = `[${text}](https://)`
      const u = a + text.length + 3
      return { value: v.slice(0, a) + ins + v.slice(b), a: u, b: u + 8 }
    })

  const insertImages = async (files: File[]) => {
    const imgs = files.filter(isImage)
    if (!imgs.length) return
    for (const f of imgs) {
      const tag = `![Uploading ${f.name || 'image'}…]()`
      apply((v, a, b) => ({ value: v.slice(0, a) + (a > 0 && v[a - 1] !== '\n' ? '\n' : '') + tag + '\n' + v.slice(b), a: a + tag.length + 2, b: a + tag.length + 2 }))
      setUploading((n) => n + 1)
      try {
        const url = await uploadNoteImage(f, meId)
        const alt = (f.name || 'image').replace(/\.[a-z0-9]+$/i, '').replace(/[[\]]/g, '')
        setBody((cur) => cur.replace(tag, `![${alt}](${url})`))
      } catch (e) {
        setBody((cur) => cur.replace(tag + '\n', '').replace(tag, ''))
        toast({ title: 'Image not added', body: (e as Error).message, tone: 'warn' })
      }
      setUploading((n) => n - 1)
      change()
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key.toLowerCase() === 'b') return e.preventDefault(), wrap('**', '**', 'bold')
    if (mod && e.key.toLowerCase() === 'i') return e.preventDefault(), wrap('*', '*', 'italic')
    if (mod && e.key.toLowerCase() === 'k') return e.preventDefault(), link()
    if (mod && e.key === 'Enter') return e.preventDefault(), void close()
    if (e.key === 'Tab') {
      e.preventDefault()
      return lines((l) => (e.shiftKey ? l.replace(/^( {1,2}|\t)/, '') : '  ' + l))
    }
    if (e.key === 'Enter' && !e.shiftKey && !mod) {
      const el = e.currentTarget
      if (el.selectionStart !== el.selectionEnd) return
      const pos = el.selectionStart
      const ls = el.value.lastIndexOf('\n', pos - 1) + 1
      const line = el.value.slice(ls, pos)
      const m = line.match(LIST)
      if (!m) return
      e.preventDefault()
      if (line.trim() === m[0].trim()) {
        // empty bullet: Enter ends the list
        apply((v) => ({ value: v.slice(0, ls) + '\n' + v.slice(pos), a: ls + 1, b: ls + 1 }))
        return
      }
      const marker = m[2].replace(/\[[xX]\]/, '[ ]').replace(/^(\d+)([.)])/, (_, n, d) => `${Number(n) + 1}${d}`)
      apply((v, a) => {
        const ins = '\n' + m[1] + marker
        return { value: v.slice(0, a) + ins + v.slice(a), a: a + ins.length, b: a + ins.length }
      })
    }
  }

  /* ---- actions ---- */
  const toTask = async () => {
    await save()
    const t = (title.trim() || plainLine(body)).slice(0, 140)
    if (!t) return toast({ title: 'Write something first', tone: 'info' })
    await supabase.from('tasks').insert({ title: t, owner: meId, day: today(), created_by: meId, notes: body.trim().slice(0, 4000) || null })
    if (rowId) {
      const { data } = await supabase.from('ideas').update({ status: 'task' }).eq('id', rowId).select().single()
      if (data) upsertLocal('ideas', data as Idea)
    }
    toast({ title: 'Task created', body: t, tone: 'xp' })
    onClose()
  }
  const park = async (status: Idea['status']) => {
    await save()
    if (rowId) {
      const { data } = await supabase.from('ideas').update({ status }).eq('id', rowId).select().single()
      if (data) upsertLocal('ideas', data as Idea)
    }
    onClose()
  }
  const [sure, setSure] = useState(false)
  const del = async () => {
    if (!sure) return setSure(true)
    if (rowId) {
      const { error } = await supabase.from('ideas').delete().eq('id', rowId)
      if (error) return toast({ title: 'Could not delete', body: error.message, tone: 'warn' })
      removeLocal('ideas', rowId)
    }
    onClose()
  }

  const showWrite = view !== 'preview'
  const showPrev = view !== 'write'
  const status = state === 'saving' ? 'Saving…' : state === 'dirty' ? 'Unsaved' : state === 'error' ? 'Not saved. Retrying on next edit' : 'Saved'

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && void close()}>
      <div className={`modal pop note-modal c-${color}`} role="dialog" aria-label="Edit note">
        <header className="note-head">
          <input className="note-title" value={title} onChange={(e) => (setTitle(e.target.value), change())} placeholder="Title (optional)" aria-label="Title" maxLength={120} />
          <div className="seg note-views" role="tablist" aria-label="View">
            {(['write', 'split', 'preview'] as View[]).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} className={`pill ${view === v ? 'on' : ''} ${v === 'split' ? 'hide-narrow' : ''}`} onClick={() => setView(v)}>
                {v === 'write' ? 'Write' : v === 'split' ? 'Split' : 'Preview'}
              </button>
            ))}
          </div>
          <button className={`icon-btn ${pinned ? 'on' : ''}`} onClick={() => (setPinned(!pinned), change())} aria-label={pinned ? 'Unpin' : 'Pin to top'} title={pinned ? 'Unpin' : 'Pin to top'}>
            {pinned ? <PinOff size={18} /> : <Pin size={18} />}
          </button>
          <button className="icon-btn" onClick={() => void close()} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {showWrite && (
          <div className="note-tools" role="toolbar" aria-label="Formatting">
            <button type="button" title="Heading" aria-label="Heading" onClick={() => prefix('## ')}><Heading2 size={16} /></button>
            <button type="button" title="Bold (Ctrl/Cmd B)" aria-label="Bold" onClick={() => wrap('**', '**', 'bold')}><Bold size={16} /></button>
            <button type="button" title="Italic (Ctrl/Cmd I)" aria-label="Italic" onClick={() => wrap('*', '*', 'italic')}><Italic size={16} /></button>
            <button type="button" title="Strikethrough" aria-label="Strikethrough" onClick={() => wrap('~~', '~~', 'text')}><Strikethrough size={16} /></button>
            <i />
            <button type="button" title="Bullet list" aria-label="Bullet list" onClick={() => prefix('- ')}><List size={16} /></button>
            <button type="button" title="Numbered list" aria-label="Numbered list" onClick={() => prefix('1. ')}><ListOrdered size={16} /></button>
            <button type="button" title="Checklist" aria-label="Checklist" onClick={() => prefix('- [ ] ')}><CheckSquare size={16} /></button>
            <button type="button" title="Quote" aria-label="Quote" onClick={() => prefix('> ')}><Quote size={16} /></button>
            <i />
            <button type="button" title="Code" aria-label="Code" onClick={() => wrap('`', '`', 'code')}><Code size={16} /></button>
            <button type="button" title="Link (Ctrl/Cmd K)" aria-label="Link" onClick={link}><Link2 size={16} /></button>
            <label className="tool-btn" title="Add image (or paste / drop one)">
              <ImagePlus size={16} />
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden onChange={(e) => { void insertImages([...(e.target.files ?? [])]); e.target.value = '' }} />
            </label>
            {uploading > 0 && <small className="muted">Uploading…</small>}
          </div>
        )}

        <div className={`note-panes ${view}`}>
          {showWrite && (
            <div className={`note-write ${drag ? 'drag' : ''}`}>
              <textarea
                ref={ta}
                value={body}
                autoFocus={!row}
                spellCheck
                placeholder={'Write in markdown…\n\n# Heading   **bold**   - [ ] checklist\nPaste or drop images right in.'}
                onChange={(e) => (setBody(e.target.value), change())}
                onKeyDown={onKeyDown}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files].filter(isImage)
                  if (files.length) {
                    e.preventDefault()
                    void insertImages(files)
                  }
                }}
                onDragOver={(e) => {
                  if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) (e.preventDefault(), setDrag(true))
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  setDrag(false)
                  const files = [...e.dataTransfer.files].filter(isImage)
                  if (files.length) {
                    e.preventDefault()
                    void insertImages(files)
                  }
                }}
                aria-label="Note"
              />
              {drag && <div className="note-drop">Drop image to add it</div>}
            </div>
          )}
          {showPrev && (
            <div className="note-prev">
              {body.trim() ? <Md src={body} onToggle={(i) => (setBody((b) => toggleCheck(b, i)), change())} /> : <p className="muted">Nothing yet. The preview shows here.</p>}
            </div>
          )}
        </div>

        <footer className="note-foot">
          <div className="note-colors" role="radiogroup" aria-label="Note colour">
            {NOTE_COLORS.map((c) => (
              <button key={c} role="radio" aria-checked={color === c} aria-label={c} className={`ncol ${c} ${color === c ? 'on' : ''}`} onClick={() => (setColor(c), change())} />
            ))}
          </div>
          <span className={`note-state ${state}`}>
            {row && <Avatar p={author} size={18} />} {status}
          </span>
          <span className="note-actions">
            {rowId && (
              <>
                <button className="btn soft sm" onClick={toTask}>
                  <ListPlus size={15} /> Make task
                </button>
                <button className="btn soft sm" onClick={() => park('later')}>Park</button>
                <button className={`btn sm ${sure ? 'danger' : 'soft'}`} onClick={del} onBlur={() => setSure(false)}>
                  <Trash2 size={15} /> {sure ? 'Delete for good?' : ''}
                </button>
              </>
            )}
            <button className="btn primary sm" onClick={() => void close()}>Done</button>
          </span>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
