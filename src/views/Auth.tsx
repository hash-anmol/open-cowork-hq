import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    if (mode === 'up') {
      const r = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name: name.trim(), invite_code: code.trim().toUpperCase() } },
      })
      if (r.error && !/rate limit|sending/i.test(r.error.message)) {
        setErr(/database error/i.test(r.error.message) ? 'That invite code is not right.' : r.error.message)
        setBusy(false)
        return
      }
    }
    const r = await supabase.auth.signInWithPassword({ email, password })
    if (r.error) setErr(r.error.message)
    setBusy(false)
  }

  return (
    <div className="auth">
      <div className="auth-art" aria-hidden>
        <div className="desk d1"><span /><i /></div>
        <div className="desk d2"><span /><i /></div>
        <div className="lamp" />
        <div className="plant" />
      </div>
      <form className="auth-card pop" onSubmit={submit}>
        <div className="brand big">
          <span className="eyes"><i /><i /></span> Cowork HQ
        </div>
        <h1>{mode === 'in' ? 'Welcome back to the office.' : 'Grab your desk.'}</h1>
        <p className="muted">Your shared office for deep work, together.</p>
        {mode === 'up' && (
          <label>
            Your name
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          </label>
        )}
        <label>
          Email
          <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input required type="password" minLength={6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {mode === 'up' && (
          <label>
            Team invite code (ask your admin)
            <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="HQ-XXXXXXXX" />
          </label>
        )}
        {err && <p className="error">{err}</p>}
        <button className="btn primary block" disabled={busy}>
          {busy ? 'One sec...' : mode === 'in' ? 'Walk in' : 'Create my desk'}
        </button>
        <button type="button" className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'New here? Join with an invite code' : 'Already have a desk? Sign in'}
        </button>
      </form>
    </div>
  )
}
