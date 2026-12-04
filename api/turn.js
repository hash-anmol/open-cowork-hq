// Vercel serverless function: mints short-lived Cloudflare TURN credentials.
// Cloudflare's free tier is 1,000 GB a month. We stop handing out relay access at 850 GB (counted both ways, so this
// over-estimates what Cloudflare bills) so the free allowance can never be exceeded.
// Optional. Without these env vars, /api/turn answers 503 and calls simply stay peer to peer (no relay).
// Env vars on the Vercel project: CF_TURN_KEY_ID and CF_TURN_API_TOKEN (plus the two VITE_SUPABASE_* vars).
const SB = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '')
const SB_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || ''
const HARD_STOP_BYTES = 850e9

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const id = process.env.CF_TURN_KEY_ID
  const token = process.env.CF_TURN_API_TOKEN
  if (!id || !token || !SB || !SB_KEY) return res.status(503).json({ error: 'TURN not configured' })
  try {
    const u = await fetch(`${SB}/rest/v1/rpc/relay_usage_month`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    const used = u.ok ? Number(await u.json()) : 0
    // If we cannot read usage we refuse rather than risk an overage.
    if (!u.ok || Number.isNaN(used)) return res.status(503).json({ error: 'usage unknown' })
    if (used >= HARD_STOP_BYTES) return res.status(429).json({ error: 'monthly relay budget reached', capped: true })
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 7200 }),
    })
    if (!r.ok) return res.status(502).json({ error: 'TURN provider refused', status: r.status })
    return res.status(200).json(await r.json())
  } catch {
    return res.status(502).json({ error: 'TURN provider unreachable' })
  }
}
