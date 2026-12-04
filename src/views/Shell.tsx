import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  CalendarDays, Flame, House, Moon, Sun, Timer, ListChecks, MessageCircle, PenTool, Plus, SlidersHorizontal, Trophy, Zap,
} from 'lucide-react'
import { useApp } from '../App'
import { OffBanner } from './OffTime'
import { offState } from '../lib/offtime'
import { useData } from '../lib/data'
import { usePresence } from '../lib/presence'
import { level, streak as streak1, teamStreak, workedDays, xpOf } from '../lib/game'
import { Avatar, STATUS, notify, useToast } from '../ui'
import { chime } from '../lib/audio'
import { useTheme } from '../lib/theme'
import Chat from './Chat'
import { NudgeMenu, TimerPill } from './TimerUI'
import type { View } from '../lib/types'

const NAV: { id: View; label: string; icon: typeof House }[] = [
  { id: 'office', label: 'Office', icon: House },
  { id: 'time', label: 'Time tracked', icon: Timer },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'plan', label: 'Tasks, goals & ideas', icon: ListChecks },
  { id: 'boards', label: 'Whiteboards', icon: PenTool },
  { id: 'score', label: 'Scoreboard', icon: Trophy },
]

const TITLES: Record<View, string> = {
  office: 'The office',
  time: 'Time tracked',
  calendar: 'Work blocks',
  plan: 'Plan',
  boards: 'Whiteboards',
  score: 'Scoreboard',
}

export default function Shell({ children }: { children: ReactNode }) {
  const { view, go, book, chatOpen, setChatOpen, openSettings } = useApp()
  const { theme, toggle: toggleTheme } = useTheme()
  const { me, meId, profiles, activity, attendance, messages, profile, sessions } = useData()
  const { peers } = usePresence()
  const toast = useToast()
  const xp = xpOf(activity, meId)
  const lv = level(xp)
  const streak = streak1(workedDays(attendance, meId, sessions))
  const together = teamStreak(attendance, profiles.map((p) => p.id), sessions)
  const here = profiles.filter((p) => peers[p.id])
  const [nudging, setNudging] = useState<{ id: string; el: HTMLElement } | null>(null)

  // Unread chat
  const [seen, setSeen] = useState(() => Number(localStorage.getItem('hq-seen') ?? 0))
  const unread = messages.filter((m) => m.user_id !== meId && new Date(m.created_at).getTime() > seen).length
  useEffect(() => {
    if (chatOpen) {
      const t = Date.now()
      setSeen(t)
      localStorage.setItem('hq-seen', String(t))
    }
  }, [chatOpen, messages.length])

  // Announce teammates' new messages and activity.
  const lastMsg = useRef(messages.at(-1)?.id)
  useEffect(() => {
    const m = messages.at(-1)
    if (!m || m.id === lastMsg.current) return
    lastMsg.current = m.id
    if (m.user_id === meId || chatOpen) return
    const who = profile(m.user_id)
    chime('msg')
    toast({ title: who?.name ?? 'Teammate', body: m.body.slice(0, 120), who })
    notify(`${who?.name ?? 'Teammate'} in chat`, m.body.slice(0, 120))
  }, [messages, meId, chatOpen, profile, toast])

  const lastAct = useRef(activity[0]?.id)
  useEffect(() => {
    const a = activity[0]
    if (!a || a.id === lastAct.current) return
    lastAct.current = a.id
    if (a.user_id === meId) return
    if (['join', 'block', 'task'].includes(a.kind)) {
      const who = profile(a.user_id)
      toast({ title: `${who?.name ?? 'Teammate'} ${a.body}`, tone: a.kind === 'join' ? 'ping' : 'xp', who })
      if (a.kind === 'join') {
        chime('join')
        notify(`${who?.name ?? 'Teammate'} ${a.body}`)
      }
    }
  }, [activity, meId, profile, toast])

  // Keep presence peers in the order of profiles; others after.
  const presenceLine = useMemo(() => {
    if (!here.length) return 'Nobody else is here yet'
    const others = here.filter((p) => p.id !== meId)
    if (!others.length) return 'Just you right now'
    return `${others.map((p) => p.name.split(' ')[0]).join(', ')} ${others.length > 1 ? 'are' : 'is'} here`
  }, [here, meId])

  return (
    <div className={`app ${chatOpen ? 'with-chat' : ''}`}>
      <nav className="rail" aria-label="Main">
        <div className="brand" title="Cowork HQ">
          <span className="eyes"><i /><i /></span>
        </div>
        <div className="rail-sep" />
        {NAV.map((n, i) => (
          <button
            key={n.id}
            className={`rail-btn ${view === n.id ? 'on' : ''} ${i === 3 || i === 5 ? 'gap' : ''}`}
            onClick={() => go(n.id)}
            aria-label={n.label}
            data-tip={n.label}
          >
            <n.icon size={22} strokeWidth={2.2} />
          </button>
        ))}
        <div className="rail-fill" />
        <button className={`rail-btn ${chatOpen ? 'on' : ''}`} onClick={() => setChatOpen(!chatOpen)} aria-label="Chat" data-tip="Chat">
          <MessageCircle size={22} strokeWidth={2.2} />
          {unread > 0 && <span className="badge">{unread}</span>}
        </button>
        <button className="rail-btn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
          {theme === 'dark' ? <Sun size={22} strokeWidth={2.2} /> : <Moon size={22} strokeWidth={2.2} />}
        </button>
        <button className="rail-btn" onClick={openSettings} aria-label="Settings" data-tip="Settings">
          <SlidersHorizontal size={22} strokeWidth={2.2} />
        </button>
        <button className="rail-me" onClick={openSettings} aria-label="Your profile">
          <Avatar p={me ?? undefined} size={44} />
        </button>
      </nav>

      <main className="stage">
        <header className="topbar">
          <div>
            <h1>{TITLES[view]}</h1>
            <p className="presence-line">
              <span className="live-dot" /> {presenceLine}
            </p>
          </div>
          <div className="topbar-right">
            <div className="here" aria-label="Who is in the office">
              {profiles.map((p) => {
                const st = peers[p.id]?.status ?? 'offline'
                const off = offState(p, Date.now())
                const tip = `${p.name}: ${off.active ? `Off time${off.note ? ` · ${off.note}` : ''}` : STATUS[st].label}${peers[p.id]?.roomTitle ? ` in ${peers[p.id]?.roomTitle}` : peers[p.id]?.timing ? ` · ${peers[p.id]?.timing}` : ''}${p.id !== meId ? '. Tap to nudge' : ''}`
                return (
                  <span key={p.id} className={`here-p ${st} ${p.id !== meId ? 'tappable' : ''}`} data-tip={nudging?.id === p.id ? undefined : tip}>
                    {p.id === meId ? (
                      <Avatar p={p} size={34} status={st} />
                    ) : (
                      <button className="here-btn" onClick={(e) => setNudging(nudging?.id === p.id ? null : { id: p.id, el: e.currentTarget })} aria-label={`Nudge ${p.name}`}>
                        <Avatar p={p} size={34} status={st} />
                      </button>
                    )}
                    {nudging?.id === p.id && <NudgeMenu anchor={nudging.el} p={p} onClose={() => setNudging(null)} />}
                  </span>
                )
              })}
            </div>
            <TimerPill />
            <span className="chip streak" data-tip={`Your streak: days in a row you worked a block (logged it, or 10+ min tracked).${together ? ` Together: ${together}.` : ''}`}>
              <Flame size={18} /> {streak}<span className="hide-md">-day streak</span>
            </span>
            <span className="chip xp" data-tip={`${lv.toNext} XP to level ${lv.lvl + 1}`}>
              <Zap size={16} /> Lv {lv.lvl} <small>{lv.title}</small>
              <i style={{ width: `${lv.pct * 100}%` }} />
            </span>
            <button className="btn primary book-btn" onClick={() => book()} aria-label="Book a block">
              <Plus size={18} strokeWidth={3} /> <span className="hide-md">Book block</span>
            </button>
          </div>
        </header>
        <OffBanner />
        <div className="content">{children}</div>
      </main>

      {chatOpen && (
        <aside className="chat-drawer slide-in">
          <Chat onClose={() => setChatOpen(false)} />
        </aside>
      )}
    </div>
  )
}
