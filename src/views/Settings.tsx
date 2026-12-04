import { useEffect, useState } from 'react'
import { Bell, Copy, Download, RefreshCw, UserMinus, Moon as OffMoon, LogOut, Monitor, Moon, Sun, Volume2 } from 'lucide-react'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { TRACKS, chime } from '../lib/audio'
import { Modal } from '../ui'
import { OffTimeModal, offSummary } from './OffTime'
import { offState } from '../lib/offtime'
import { useTheme, type ThemePref } from '../lib/theme'

const PALETTE = ['#4f7cff', '#ff7a59', '#22b07d', '#a35cff', '#ff4f8b', '#f5a623', '#1fb6c9', '#5b5f6b']

export default function Settings({ onClose }: { onClose: () => void }) {
  const { me } = useData()
  const [name, setName] = useState(me?.name ?? '')
  const [color, setColor] = useState(me?.color ?? PALETTE[0])
  const [musicPick, setMusic] = useState(me?.focus_music ?? 'rain')
  const { pref, setPref } = useTheme()
  const [offOpen, setOffOpen] = useState(false)
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied')
  const save = async () => {
    if (!me) return
    await supabase.from('profiles').update({ name: name.trim() || me.name, color, focus_music: musicPick }).eq('id', me.id)
    onClose()
  }
  const standalone = window.matchMedia('(display-mode: standalone)').matches

  return (
    <>
    <Modal title="Your desk" onClose={onClose}>
      <div className="form">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div>
          <span className="label">Your colour</span>
          <div className="swatches">
            {PALETTE.map((c) => (
              <button key={c} type="button" aria-label={c} className={`swatch round ${color === c ? 'on' : ''}`} style={{ background: c, borderColor: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        <div>
          <span className="label">Appearance</span>
          <div className="seg full" role="radiogroup" aria-label="Appearance">
            {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['auto', 'Auto', Monitor]] as [ThemePref, string, typeof Sun][]).map(([v, label, Icon]) => (
              <button key={v} type="button" role="radio" aria-checked={pref === v} className={`pill ${pref === v ? 'on' : ''}`} onClick={() => setPref(v)}>
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="off-card" onClick={() => setOffOpen(true)}>
          <OffMoon size={20} />
          <span>
            <b>Off time</b>
            <small>{me?.off_on ? `${offSummary(me)}${offState(me, Date.now()).active ? ' · on now' : ''}` : 'Off. Set hours you stop working.'}</small>
          </span>
          <em>{me?.off_on ? 'Edit' : 'Set up'}</em>
        </button>
        <label>
          Default focus sound
          <select value={musicPick} onChange={(e) => setMusic(e.target.value)}>
            {TRACKS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}: {t.hint}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <button
            className="btn soft"
            type="button"
            disabled={perm === 'granted' || perm === 'denied'}
            onClick={async () => setPerm(await Notification.requestPermission())}
          >
            <Bell size={16} /> {perm === 'granted' ? 'Notifications on' : perm === 'denied' ? 'Notifications blocked in browser' : 'Turn on notifications'}
          </button>
          <button className="btn soft" type="button" onClick={() => chime('win')}>
            <Volume2 size={16} /> Test sound
          </button>
        </div>
        {!standalone && (
          <div className="install-tip">
            <Download size={18} />
            <div>
              <b>Install the app</b>
              <p className="small">
                Mac (Chrome): install icon in the address bar. Mac (Safari): File, Add to Dock. iPad: Share, Add to Home Screen.
              </p>
            </div>
          </div>
        )}
        <TeamAdmin />
        <div className="row end">
          <button className="btn soft danger" type="button" onClick={() => supabase.auth.signOut()}>
            <LogOut size={16} /> Sign out
          </button>
          <button className="btn primary" type="button" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </Modal>
    {offOpen && <OffTimeModal onClose={() => setOffOpen(false)} />}
    </>
  )
}

/** Invite code and member removal: shown to the team admin only. Everyone else is told who to ask. */
function TeamAdmin() {
  const { profiles, meId } = useData()
  const [admin, setAdmin] = useState<boolean | null>(null)
  const [code, setCode] = useState('')
  const [shown, setShown] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let live = true
    ;(async () => {
      const a = await supabase.rpc('am_i_admin')
      if (!live) return
      setAdmin(a.data === true)
      if (a.data === true) {
        const c = await supabase.rpc('get_invite_code')
        if (live && typeof c.data === 'string') setCode(c.data)
      }
    })()
    return () => {
      live = false
    }
  }, [])
  if (admin === null) return null
  if (!admin) return <p className="muted small">To add a teammate, ask your team admin for the invite code and send them this app's link.</p>
  const rotate = async () => {
    if (!confirm('Make a new invite code? The old one stops working. People already in are not affected.')) return
    const r = await supabase.rpc('rotate_invite_code')
    if (r.error) return setMsg(r.error.message)
    setCode(r.data as string)
    setShown(true)
    setMsg('New code ready.')
  }
  const remove = async (id: string, name: string) => {
    if (!confirm(`Remove ${name} from the team? Their account and everything they added goes with it.`)) return
    const r = await supabase.rpc('remove_member', { p_user: id })
    setMsg(r.error ? r.error.message : `${name} removed. Reload to refresh the list.`)
  }
  return (
    <div className="team-admin">
      <b>Your team</b>
      <p className="muted small">Send teammates this app's link and the invite code. Only you, the admin, can see it.</p>
      <div className="row">
        <code className="invite-code">{shown ? code : '••••••••••••'}</code>
        <button className="btn soft sm" type="button" onClick={() => setShown((v) => !v)}>
          {shown ? 'Hide' : 'Show'}
        </button>
        <button
          className="btn soft sm"
          type="button"
          onClick={async () => {
            await navigator.clipboard?.writeText(code)
            setMsg('Copied.')
          }}
        >
          <Copy size={14} /> Copy
        </button>
        <button className="btn soft sm" type="button" onClick={rotate}>
          <RefreshCw size={14} /> New code
        </button>
      </div>
      <ul className="member-list">
        {profiles
          .filter((p) => p.id !== meId)
          .map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <button className="icon-btn" type="button" aria-label={`Remove ${p.name}`} onClick={() => remove(p.id, p.name)}>
                <UserMinus size={15} />
              </button>
            </li>
          ))}
      </ul>
      {msg && <p className="small">{msg}</p>}
    </div>
  )
}
