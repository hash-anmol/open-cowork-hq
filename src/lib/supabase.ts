import { createClient, type RealtimeChannel, type RealtimeChannelOptions } from '@supabase/supabase-js'

// Your own Supabase project. `npm run setup` writes these into .env.local; on a host (Vercel, Cloudflare Pages...)
// set them as environment variables. The publishable key is safe in the browser: row-level security guards the data.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim()
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim()

/** False until the two settings above exist: the app then shows a setup page instead of crashing. */
export const configured = Boolean(url && key)

export const supabase = createClient(url || 'http://localhost:54321', key || 'not-configured', {
  auth: { persistSession: true, autoRefreshToken: true },
  // worker: heartbeats run in a Web Worker so background tabs don't silently drop off the floor.
  realtime: { params: { eventsPerSecond: 20 }, worker: true, heartbeatIntervalMs: 15000 },
})

/** supabase.channel() hands back an existing channel with the same name, even one still closing.
 *  Remove any leftover first so every join starts clean. */
export async function freshChannel(topic: string, opts?: RealtimeChannelOptions): Promise<RealtimeChannel> {
  const old = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`)
  if (old) await supabase.removeChannel(old)
  return supabase.channel(topic, opts)
}

// Lets us inspect live connections from the browser console when something does not sync.
;(window as unknown as { __hq: unknown }).__hq = { supabase }
