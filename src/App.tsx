import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './lib/supabase'
import SetupNeeded from './views/SetupNeeded'
import { DataProvider, useData } from './lib/data'
import { PresenceProvider, usePresence } from './lib/presence'
import type { Block, Occurrence, View } from './lib/types'
import { Toasts, notify, useToast } from './ui'
import { chime } from './lib/audio'
import { occurrences } from './lib/time'
import Auth from './views/Auth'
import Shell from './views/Shell'
import Office from './views/Office'
import Calendar from './views/Calendar'
import Plan from './views/Plan'
import Time from './views/Time'
import { TimerProvider } from './lib/track'
import Score from './views/Score'
import Room from './views/Room'
import BlockModal from './views/BlockModal'
import Settings from './views/Settings'
import { OffTimeWatch } from './views/OffTime'
import { offState, whenLabel } from './lib/offtime'

const Boards = lazy(() => import('./views/Boards'))

type AppCtx = {
  view: View
  go: (v: View) => void
  book: (prefill?: Partial<Block>) => void
  edit: (b: Block) => void
  join: (o: Occurrence) => void
  room: Occurrence | null
  chatOpen: boolean
  setChatOpen: (b: boolean) => void
  openSettings: () => void
}
const Ctx = createContext<AppCtx | null>(null)
export const useApp = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp outside provider')
  return c
}

const VIEWS: View[] = ['office', 'time', 'calendar', 'plan', 'boards', 'score']
const fromHash = (): View => {
  const raw = location.hash.replace('#', '')
  // Old links: tasks, goals and ideas now live inside Plan.
  if (raw === 'tasks' || raw === 'goals' || raw === 'ideas') {
    try {
      localStorage.setItem('hq-plan-tab', raw)
    } catch {
      /* ignore */
    }
    return 'plan'
  }
  return VIEWS.includes(raw as View) ? (raw as View) : 'office'
}

/** Free video relay budget: warn early, stop well before the free allowance (1,000 GB a month). */
function RelayWatch() {
  const [gb, setGb] = useState(0)
  const month = new Date().toISOString().slice(0, 7)
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem('hq-relay-seen') ?? ''
    } catch {
      return ''
    }
  })
  useEffect(() => {
    const load = () =>
      supabase.rpc('relay_usage_month').then(({ data }) => {
        const n = Number(data)
        if (Number.isFinite(n)) setGb(n / 1e9)
      })
    load()
    const i = window.setInterval(load, 30 * 60_000)
    return () => clearInterval(i)
  }, [])
  const level = gb >= 850 ? 'stopped' : gb >= 700 ? 'high' : gb >= 400 ? 'warn' : ''
  const key = `${month}:${level}`
  if (!level || seen === key) return null
  const text =
    level === 'stopped'
      ? `Video relay is switched off for the rest of the month (${Math.round(gb)} of 1,000 GB used) so it never goes over the free limit. Calls still work on friendly networks.`
      : `Video relay has used about ${Math.round(gb)} of the free 1,000 GB this month.${level === 'high' ? ' It switches itself off at 850 GB.' : ''} Turning cameras off saves the most.`
  return (
    <div className={`relay-banner ${level}`} role="status">
      <span>{text}</span>
      <button
        onClick={() => {
          setSeen(key)
          try {
            localStorage.setItem('hq-relay-seen', key)
          } catch {
            /* ignore */
          }
        }}
      >
        Got it
      </button>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) return <SetupNeeded />
  if (session === undefined) return <div className="boot"><span className="eyes big"><i /><i /></span></div>
  if (!session) return <Auth />
  return (
    <Toasts>
      <DataProvider session={session}>
        <PresenceProvider meId={session.user.id}>
          <Workspace />
        </PresenceProvider>
      </DataProvider>
    </Toasts>
  )
}

function Workspace() {
  const [view, setView] = useState<View>(fromHash)
  const [room, setRoom] = useState<Occurrence | null>(null)
  const [mini, setMini] = useState(false) // room shrunk to a floating card so you can use the rest of the app
  const [modal, setModal] = useState<{ prefill?: Partial<Block>; block?: Block } | null>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [settings, setSettings] = useState(false)
  const { setPresence, onPing } = usePresence()
  const { profile, meId, loading, me, blocks } = useData()
  const toast = useToast()

  // The room keeps its identity (key) for the whole visit, but follows edits to the block: change a focus block to a
  // chat block from the calendar and the phase, mics and timer in the open room change with it.
  const liveRoom = useMemo<Occurrence | null>(() => {
    if (!room) return null
    const b = blocks.find((x) => x.id === room.block.id)
    if (!b || b === room.block) return room
    const runs = occurrences(b, room.start - 36 * 3600_000, room.start + 36 * 3600_000)
    const run = runs.find((o) => o.key === room.key) ?? runs.sort((x, y) => Math.abs(x.start - room.start) - Math.abs(y.start - room.start))[0]
    return run ? { ...run, key: room.key } : room
  }, [room, blocks])

  useEffect(() => {
    const h = () => setView(fromHash())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  useEffect(() => {
    setPresence({ view: room ? 'room' : view })
  }, [view, room, setPresence])

  // Pings from teammates: waves, high-fives, knocks.
  useEffect(
    () =>
      onPing((p) => {
        if (p.to && p.to !== meId) return
        const who = profile(p.from)
        if (p.kind === 'ack') {
          const what = p.note === 'nudge' ? 'nudge' : p.note === 'highfive' ? 'high five' : p.note === 'knock' ? 'knock' : p.note === 'coffee' ? 'coffee invite' : 'wave'
          toast({ title: `${who?.name.split(' ')[0] ?? 'They'} got your ${what}`, tone: 'xp', who })
          return
        }
        const words = {
          wave: 'waved at you',
          highfive: 'sent you a high five',
          knock: 'is knocking. Got a minute?',
          cheer: 'is cheering you on',
          coffee: 'wants a coffee break',
          nudge: 'nudged you',
        }[p.kind as Exclude<typeof p.kind, 'ack'>]
        chime('ping')
        toast({ title: `${who?.name ?? 'Someone'} ${words}`, body: p.note, tone: 'ping', who })
        notify(`${who?.name ?? 'Someone'} ${words}`, p.note)
        document.body.classList.add('shake')
        setTimeout(() => document.body.classList.remove('shake'), 600)
      }),
    [onPing, meId, profile, toast],
  )

  const go = useCallback((v: View) => {
    location.hash = v
    setView(v)
  }, [])
  const ctx = useMemo<AppCtx>(
    () => ({
      view,
      go,
      room,
      chatOpen,
      setChatOpen,
      book: (prefill) => setModal({ prefill }),
      edit: (block) => setModal({ block }),
      join: (o) => {
        const off = offState(me, Date.now())
        if (off.active) {
          toast({ title: 'It’s your off time', body: `Work blocks open again ${whenLabel(off.endsAt!, Date.now())}.`, tone: 'warn' })
          return
        }
        setRoom(o)
        setMini(false)
      },
      openSettings: () => setSettings(true),
    }),
    [view, go, room, chatOpen, me, toast],
  )

  if (loading || !me)
    return (
      <div className="boot">
        <span className="eyes big"><i /><i /></span>
        <p>Unlocking the office...</p>
      </div>
    )

  return (
    <Ctx.Provider value={ctx}>
      <TimerProvider inRoom={!!room}>
      <RelayWatch />
      <OffTimeWatch room={liveRoom} />
      <Shell>
        {view === 'office' && <Office />}
        {view === 'time' && <Time />}
        {view === 'calendar' && <Calendar />}
        {view === 'plan' && <Plan />}
        {view === 'boards' && (
          <Suspense fallback={<div className="boot inline">Rolling out the whiteboard...</div>}>
            <Boards />
          </Suspense>
        )}
        {view === 'score' && <Score />}
      </Shell>
      {room && liveRoom && (
        <Room
          occ={liveRoom}
          mini={mini}
          onMini={setMini}
          onLeave={() => {
            setRoom(null)
            setMini(false)
          }}
        />
      )}
      {modal && <BlockModal prefill={modal.prefill} block={modal.block} onClose={() => setModal(null)} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
      </TimerProvider>
    </Ctx.Provider>
  )
}
