# Cowork HQ

**A shared online office for small remote teams.** Live work blocks with locked mics, presence, a shared calendar, tasks, whiteboards, goals, an idea inbox, chat, focus music and a scoreboard. Installs as an app on Mac, iPad and phones. It runs on free tiers: your own Supabase project plus any static host.

> Each team runs **its own copy** with **its own database**. Nothing is shared with anyone else, and nobody has to trust a third party with their chats and tasks.

## Set it up (about 5 minutes)

You need: [Node.js 20+](https://nodejs.org), a free [Supabase](https://supabase.com) account, and a free [Vercel](https://vercel.com) account (or any static host) to put it online.

```bash
git clone https://github.com/hash-anmol/open-cowork-hq.git
cd open-cowork-hq
npm install
npm run setup
```

`npm run setup` asks for one thing: a Supabase access token ([make one here](https://supabase.com/dashboard/account/tokens), it is used for that run only and never saved). Then it:

1. creates a new Supabase project for you, or uses one you pick,
2. installs every table, security rule and storage bucket,
3. turns off email confirmation (your invite code is the gate),
4. writes `.env.local`, and
5. prints your **team invite code**.

Try it: `npm run dev`, open <http://localhost:5173>, choose **Join with an invite code**. **The first person to sign up becomes the team admin.** The admin sees the invite code in Settings, can change it, and can remove people.

## Put it online

**Vercel:** import your fork of this repo, and add two environment variables (the setup script prints them):

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<your-project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | the publishable key from `.env.local` |

Deploy, then share the address and the invite code with your team.

**Cloudflare Pages / Netlify / any static host:** build command `npm run build`, output folder `dist`, same two variables. (Only the optional call relay below needs Vercel's `/api` function.)

Then, in Supabase, **Authentication > URL Configuration**, set *Site URL* to your deployed address.

## Updating

```bash
git pull
npm install
npm run db:migrate    # applies any new database changes, skips what you already have
```

Then redeploy. Migrations are tracked, so running this is always safe.

## Optional: video-call relay

Calls go directly between devices, which works on most networks. For strict office or school networks you can add a free [Cloudflare Calls TURN](https://developers.cloudflare.com/calls/turn/) key: set `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN` on your Vercel project. The app stops using the relay at 850 GB a month so you never leave Cloudflare's free allowance. Without the keys, nothing breaks.

## Other ways to set up the database

- **Local development with Docker:** `supabase start`, then `npm run setup -- --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres --api-url http://127.0.0.1:54321 --key <anon key from "supabase status">`
- **Self-hosted Supabase or any Postgres with the Supabase auth schema:** same command with your own addresses.
- **By hand:** run each file in `supabase/migrations/` in order in the Supabase SQL editor, copy `.env.example` to `.env.local`, and read your invite code from `select value from private.settings where key = 'invite_code'`.

## Good to know

- **One team per installation.** Everyone with the invite code can see and edit everything the team shares. See [SECURITY.md](SECURITY.md).
- **Supabase free projects pause after a week with no activity.** An active team never notices; if yours pauses, press "Restore" in the Supabase dashboard.
- Free Supabase limits (500 MB database, 1 GB file storage, 200 live connections) are far more than a team of a few people uses.

## What is inside

| Area | What it does |
| --- | --- |
| Office | Each person's desk shows their live status, current block, pledge, time left, focus minutes, streak and level. Wave, high-five, knock or ask for coffee. |
| Work blocks | Book one-off, daily or weekday blocks with custom focus/break lengths and rounds. Join anyone's block. |
| Block room | Shared timer ring, optional camera, mics locked in focus and unlocked on breaks, pledges, chat, focus music, knock. Wrap-up logs result and proof for XP. |
| Calendar | 3-day or week grid, a now line, overlapping blocks side by side, avatars of who joined, and a live badge. Click a slot to book. |
| Tasks | Today's tasks per person: todo, doing, done. Drag between columns, carry over unfinished work, link to goals. |
| Whiteboards | Excalidraw boards that save automatically and sync live with both cursors. Create, rename, search, reopen. |
| Goals | Shared or personal targets with progress, due date and linked tasks. |
| Ideas | Capture, vote, park or turn into a task. |
| Chat | Team chat with typing indicator, quick replies, unread badge and notifications. |
| Scoreboard | Team streak, 7-day focus chart, XP levels and badges. |
| Focus music | Rain, lo-fi, brown noise, ocean, café. Generated in the browser, no downloads, pauses on breaks. |

## Stack

- React 19, TypeScript and Vite, installable as a PWA (vite-plugin-pwa)
- Supabase (free plan) for Postgres, auth, row-level security, realtime presence, broadcast and database changes
- WebRTC peer-to-peer video and audio, with Supabase Realtime as signaling and public STUN servers
- Excalidraw for whiteboards
- Hosting: Vercel, Cloudflare Pages, Netlify or any static host

## Run locally

```bash
npm install
npm run dev
```

The Supabase URL and publishable key in `src/lib/supabase.ts` are safe to ship to the browser, since row-level security protects the data. To point at another project, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.

## Joining the team

Sign up with the **team invite code**. A database trigger rejects any sign-up without it, so strangers can't get in. The code lives in `private.settings` and never ships in the app. Change it with:

```sql
update private.settings set value = 'HQ-NEWCODE' where key = 'invite_code';
```

## Database

The schema lives in `supabase/migrations/`. Tables: `profiles`, `blocks`, `attendance`, `tasks`, `goals`, `ideas`, `messages`, `boards`, `activity`. All of them use RLS, and only signed-in teammates can read or write.

## Known limits

- Video is peer-to-peer with STUN only. On strict networks such as some offices or hotspots, a call may not connect. A TURN relay (Cloudflare Realtime, first 1,000 GB a month free) fixes it.
- The free Supabase project pauses after one idle week. Opening the app wakes it, or you can resume it in the dashboard.
- The mic lock applies to calls inside this app only.
