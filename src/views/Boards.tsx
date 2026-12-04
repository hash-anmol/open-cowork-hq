import { useCallback, useEffect, useRef, useState } from 'react'
import { Excalidraw, CaptureUpdateAction, reconcileElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { Plus, Search, Trash2, ArrowLeft, PenTool } from 'lucide-react'
import { freshChannel, supabase } from '../lib/supabase'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { Avatar, Empty } from '../ui'
import { ago } from '../lib/time'
import { useTheme } from '../lib/theme'

type El = { id: string; version: number; versionNonce: number; isDeleted?: boolean; [k: string]: unknown }

export default function Boards() {
  const { boards, meId, profile, act } = useData()
  const { peers } = usePresence()
  const [openId, setOpenId] = useState<string | null>(() => localStorage.getItem('hq-board'))
  const [q, setQ] = useState('')
  const open = boards.find((b) => b.id === openId)

  useEffect(() => {
    if (openId) localStorage.setItem('hq-board', openId)
    else localStorage.removeItem('hq-board')
  }, [openId])

  const create = async () => {
    const name = `Board ${new Date().toLocaleDateString([], { month: 'short', day: 'numeric' })}`
    const { data } = await supabase.from('boards').insert({ name, updated_by: meId }).select('id').single()
    if (data) {
      setOpenId(data.id)
      act('board', `opened a new whiteboard “${name}”`, 2)
    }
  }

  if (open) return <BoardCanvas key={open.id} id={open.id} name={open.name} onBack={() => setOpenId(null)} />

  const list = boards.filter((b) => b.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="boards">
      <div className="toolbar">
        <label className="search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search boards" aria-label="Search boards" />
        </label>
        <button className="btn primary" onClick={create}>
          <Plus size={18} /> New whiteboard
        </button>
      </div>
      {list.length === 0 ? (
        <Empty title="No whiteboards yet" hint="Sketch flows, plan the week, map ideas. Everything saves and syncs live.">
          <button className="btn primary" onClick={create}>
            <PenTool size={18} /> Start the first board
          </button>
        </Empty>
      ) : (
        <div className="board-grid">
          {list.map((b) => {
            const live = Object.values(peers).filter((p) => p.board === b.id && p.user_id !== meId)
            return (
            <button key={b.id} className={`board-card ${live.length ? 'is-live' : ''}`} onClick={() => setOpenId(b.id)}>
              {live.length > 0 && (
                <span className="board-live">
                  <i /> {live.map((p) => profile(p.user_id)?.name.split(' ')[0] ?? 'Teammate').join(', ')} drawing now. Tap to join
                </span>
              )}
              <div className="board-thumb" aria-hidden>
                <span />
                <span />
                <span />
              </div>
              <b>{b.name}</b>
              <span className="muted small">
                <Avatar p={profile(b.updated_by)} size={18} /> edited {ago(b.updated_at)}
              </span>
            </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function BoardCanvas({ id, name, onBack }: { id: string; name: string; onBack: () => void }) {
  const { theme } = useTheme()
  const { meId, me, profile } = useData()
  const { setPresence, peers } = usePresence()
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const [initial, setInitial] = useState<{ elements: El[]; files: Record<string, any> } | null>(null)
  const [title, setTitle] = useState(name)
  const [here, setHere] = useState<string[]>([])
  const known = useRef(new Map<string, number>())
  const ch = useRef<RealtimeChannel | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  const sendTimer = useRef<number | undefined>(undefined)
  const collaborators = useRef(new Map<string, any>())
  const pending = useRef(new Map<string, El>())
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  apiRef.current = api
  // The newest copy of the whole drawing lives here, not only inside Excalidraw. When the board is closed Excalidraw
  // empties its own scene before our cleanup runs, so saving "from Excalidraw" at that moment wiped the board.
  const latest = useRef<El[]>([])
  const latestFiles = useRef<Record<string, any>>({})
  const loaded = useRef(false)
  const dirty = useRef(false)
  const saving = useRef(false)
  const again = useRef(false)
  const fileTimer = useRef<number | undefined>(undefined)

  // Tell the office which board we are on, so the other person can jump in.
  useEffect(() => {
    setPresence({ board: id })
    return () => setPresence({ board: null })
  }, [id, setPresence])

  // Realtime messages have a size limit, so cut big boards into pieces by size rather than by count.
  const sendEls = useCallback((els: El[]) => {
    let batch: El[] = []
    let size = 0
    const flush = () => {
      if (batch.length) ch.current?.send({ type: 'broadcast', event: 'els', payload: { elements: batch } })
      batch = []
      size = 0
    }
    for (const e of els) {
      const n = JSON.stringify(e).length
      if (size + n > 100_000) flush()
      batch.push(e)
      size += n
    }
    flush()
  }, [])

  // Save by merging with what is already in the database, so two people drawing never overwrite each other,
  // and never from a scene that is not fully loaded.
  const saveNow = useCallback(async () => {
    clearTimeout(saveTimer.current)
    if (!loaded.current || !dirty.current) return
    if (saving.current) {
      again.current = true
      return
    }
    saving.current = true
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const mine = latest.current
        const { data: row } = await supabase.from('boards').select('scene,updated_at').eq('id', id).maybeSingle()
        if (!row) return // the board was deleted
        const scene = (row.scene ?? {}) as { elements?: El[]; files?: Record<string, any> }
        const theirs = scene.elements ?? []
        if (!mine.length && theirs.length) {
          dirty.current = false // an empty copy must never replace a drawing
          return
        }
        const merged = (reconcileElements(mine as any, theirs as any, {} as any) as unknown as El[]).filter((e) => !e.isDeleted)
        const used = new Set(merged.map((e) => e.fileId as string | undefined).filter(Boolean) as string[])
        const pool = { ...(scene.files ?? {}), ...latestFiles.current }
        const files: Record<string, any> = {}
        for (const f of used) if (pool[f]) files[f] = pool[f]
        const { data: ok } = await supabase
          .from('boards')
          .update({ scene: { elements: merged, files }, updated_by: meId, updated_at: new Date().toISOString() })
          .eq('id', id)
          .eq('updated_at', row.updated_at)
          .select('id')
        if (ok?.length) {
          dirty.current = false
          return
        }
      }
    } catch {
      /* try again on the next change */
    } finally {
      saving.current = false
      if (again.current) {
        again.current = false
        void saveNow()
      }
    }
  }, [id, meId])

  // Never lose the last second of drawing when the tab closes or the board is left.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') void saveNow()
    }
    const hide = () => void saveNow()
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', hide)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', hide)
      if (pending.current.size) {
        sendEls([...pending.current.values()])
        pending.current.clear()
      }
      clearTimeout(sendTimer.current)
      clearTimeout(fileTimer.current)
      void saveNow()
    }
  }, [saveNow, sendEls])

  useEffect(() => {
    supabase
      .from('boards')
      .select('scene')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        const sc = (data?.scene ?? {}) as { elements?: El[]; files?: Record<string, any> }
        const els = (sc.elements ?? []) as El[]
        els.forEach((e) => known.current.set(e.id, e.version))
        latest.current = els
        latestFiles.current = sc.files ?? {}
        loaded.current = true
        setInitial({ elements: els, files: sc.files ?? {} })
      })
  }, [id])

  // Pictures are too big to broadcast, so a teammate's pasted image arrives through the database a moment later.
  const fetchMissingFiles = useCallback(
    (a: ExcalidrawImperativeAPI, els: El[], tries = 0) => {
      const have = a.getFiles()
      const need = els.filter((e) => e.type === 'image' && !e.isDeleted && e.fileId && !have[e.fileId as string])
      if (!need.length || tries > 5) return
      clearTimeout(fileTimer.current)
      fileTimer.current = window.setTimeout(async () => {
        const { data } = await supabase.from('boards').select('scene').eq('id', id).maybeSingle()
        const files = ((data?.scene as { files?: Record<string, any> })?.files ?? {}) as Record<string, any>
        const got = need.map((e) => files[e.fileId as string]).filter(Boolean)
        if (got.length) a.addFiles(got)
        if (got.length < need.length) fetchMissingFiles(a, els, tries + 1)
      }, 2000 + tries * 1500)
    },
    [id],
  )

  useEffect(() => {
    if (!api) return
    let dead = false
    let c: RealtimeChannel | null = null
    freshChannel(`board-${id}`, { config: { broadcast: { self: false }, presence: { key: meId } } }).then((ch) => {
      if (dead) return void supabase.removeChannel(ch)
      c = ch
      wire(ch)
    })
    const wire = (c: RealtimeChannel) => {
    c.on('broadcast', { event: 'els' }, ({ payload }) => {
      const remote = (payload.elements ?? []) as El[]
      remote.forEach((e) => known.current.set(e.id, Math.max(known.current.get(e.id) ?? 0, e.version)))
      const merged = reconcileElements(api.getSceneElementsIncludingDeleted() as any, remote as any, api.getAppState())
      api.updateScene({ elements: merged as any, captureUpdate: CaptureUpdateAction.NEVER })
      fetchMissingFiles(api, remote)
    })
    c.on('broadcast', { event: 'ptr' }, ({ payload }) => {
      const p = profile(payload.user)
      collaborators.current.set(payload.user, {
        username: p?.name ?? 'Teammate',
        pointer: { x: payload.x, y: payload.y, tool: 'pointer' },
        button: payload.button,
        color: { background: p?.color ?? '#4f7cff', stroke: p?.color ?? '#4f7cff' },
        id: payload.user,
      })
      api.updateScene({ collaborators: new Map(collaborators.current) as any })
    })
    // When someone joins, hand them the whole board so they never wait for the database.
    c.on('presence', { event: 'join' }, ({ key }) => {
      if (key === meId) return
      sendEls(api.getSceneElementsIncludingDeleted() as unknown as El[])
    })
    c.on('presence', { event: 'sync' }, () => {
      const ids = Object.keys(c.presenceState())
      setHere(ids)
      for (const k of [...collaborators.current.keys()]) if (!ids.includes(k)) collaborators.current.delete(k)
      api.updateScene({ collaborators: new Map(collaborators.current) as any })
    })
    c.subscribe((s) => {
      if (s === 'SUBSCRIBED') c.track({ at: Date.now() })
    })
    ch.current = c
    }
    return () => {
      dead = true
      if (c) supabase.removeChannel(c)
      ch.current = null
    }
  }, [api, id, meId, profile, sendEls, fetchMissingFiles])

  const onChange = useCallback(
    (elements: readonly any[], _app: unknown, files: Record<string, any>) => {
      if (!loaded.current) return
      latest.current = elements as El[]
      const newFiles = Object.keys(files ?? {}).some((k) => !latestFiles.current[k])
      latestFiles.current = { ...latestFiles.current, ...(files ?? {}) }
      const changed = (elements as El[]).filter((e) => (known.current.get(e.id) ?? -1) < e.version)
      if (!changed.length && !newFiles) return
      dirty.current = true
      changed.forEach((e) => {
        known.current.set(e.id, e.version)
        pending.current.set(e.id, e)
      })
      clearTimeout(sendTimer.current)
      sendTimer.current = window.setTimeout(() => {
        const batch = [...pending.current.values()]
        pending.current.clear()
        sendEls(batch)
      }, 50)
      clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(saveNow, newFiles ? 400 : 1200)
    },
    [saveNow, sendEls],
  )

  const lastPtr = useRef(0)
  const onPointer = useCallback(
    (p: { pointer: { x: number; y: number }; button: string }) => {
      const t = performance.now()
      if (t - lastPtr.current < 50) return
      lastPtr.current = t
      ch.current?.send({ type: 'broadcast', event: 'ptr', payload: { user: meId, x: p.pointer.x, y: p.pointer.y, button: p.button } })
    },
    [meId],
  )

  const rename = async () => {
    const n = title.trim()
    if (n && n !== name) await supabase.from('boards').update({ name: n }).eq('id', id)
  }

  return (
    <div className="board-open card">
      <div className="board-bar">
        <button className="btn soft sm" onClick={onBack}>
          <ArrowLeft size={16} /> All boards
        </button>
        <input className="board-name" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={rename} aria-label="Board name" />
        <span className="here-inline">
          {[...new Set([...here, meId, ...Object.values(peers).filter((x) => x.board === id).map((x) => x.user_id)])].map((u) => (
            <Avatar key={u} p={profile(u) ?? (u === meId ? me ?? undefined : undefined)} size={28} ring />
          ))}
          <small className="muted">{new Set([...here, meId, ...Object.values(peers).filter((x) => x.board === id).map((x) => x.user_id)]).size > 1 ? 'drawing together live' : 'only you on this board'}</small>
        </span>
        <button
          className="icon-btn"
          aria-label="Delete board"
          title="Delete board"
          onClick={async () => {
            if (!window.confirm('Delete this board for both of you?')) return
            await supabase.from('boards').delete().eq('id', id)
            onBack()
          }}
        >
          <Trash2 size={16} />
        </button>
      </div>
      <div className="excali">
        {initial ? (
          <Excalidraw
            excalidrawAPI={setApi}
            initialData={{ elements: initial.elements as any, files: initial.files as any, appState: { viewBackgroundColor: '#fffdf8' }, scrollToContent: true }}
            onChange={onChange}
            onPointerUpdate={onPointer as any}
            isCollaborating
            theme={theme}
            UIOptions={{ canvasActions: { toggleTheme: false } }}
          />
        ) : (
          <div className="boot inline">Loading board...</div>
        )}
      </div>
    </div>
  )
}
