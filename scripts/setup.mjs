#!/usr/bin/env node
/* Cowork HQ setup: creates (or reuses) your Supabase project, installs the database, and writes .env.local.

   npm run setup                      guided: asks for a Supabase access token, then does everything
   npm run db:migrate                 apply new migrations after you pull an update

   Flags (all optional; with these it runs without any questions):
     --token sbp_...        Supabase access token (or env SUPABASE_ACCESS_TOKEN)
     --new                  create a new Supabase project          --name "my-hq" --org <org slug> --region ap-south-1
     --ref <project ref>    use an existing project instead
     --db-url <postgres://> apply migrations straight to a Postgres (local `supabase start`, self-hosted Supabase),
                            pair with --api-url <https://...> and --key <publishable key>
     --site-url <https://>  your deployed address (used in auth emails)
     --migrate              only apply pending migrations
     --yes                  accept defaults
   The token is used for this run only and is never written to disk. */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import readline from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations')
const ENV_FILE = path.join(ROOT, '.env.local')
const API = process.env.SUPABASE_MANAGEMENT_API || 'https://api.supabase.com' // override only for testing
const REGIONS = ['us-east-1', 'us-west-1', 'eu-west-1', 'eu-central-1', 'ap-south-1', 'ap-southeast-1', 'ap-northeast-1', 'sa-east-1']

const arg = (() => {
  const a = process.argv.slice(2), o = {}
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue
    const k = a[i].slice(2)
    o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true
  }
  return o
})()

const c = (n, s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s)
const say = (s = '') => console.log(s)
const step = (s) => console.log(`\n${c(1, '›')} ${c(1, s)}`)
const ok = (s) => console.log(`  ${c(32, '✓')} ${s}`)
const warn = (s) => console.log(`  ${c(33, '!')} ${s}`)
const die = (s) => { console.error(`\n${c(31, 'Setup stopped:')} ${s}\n`); process.exit(1) }

if (Number(process.versions.node.split('.')[0]) < 20) die(`Node 20 or newer is needed (you have ${process.versions.node}).`)

const interactive = process.stdin.isTTY && !arg.yes
const rl = interactive ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null
async function ask(q, def) {
  if (!interactive) return def
  const a = (await rl.question(`  ${q}${def ? ` ${c(2, `(${def})`)}` : ''} `)).trim()
  return a || def
}
async function choose(q, items, labelOf) {
  if (items.length === 1) return items[0]
  if (!interactive) die(`${q} Pass the choice as a flag (see the top of scripts/setup.mjs).`)
  say(`\n  ${q}`)
  items.forEach((it, i) => say(`    ${i + 1}) ${labelOf(it)}`))
  for (;;) {
    const n = Number(await ask('Number:'))
    if (n >= 1 && n <= items.length) return items[n - 1]
  }
}

/* ---------- database access: Management API or a direct Postgres connection ---------- */
async function mgmt(method, p, body, token) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(API + p, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (r.status === 429) { await sleep(3000 * (attempt + 1)); continue }
    const text = await r.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
    if (!r.ok) {
      const msg = json?.message || json?.error || text || r.statusText
      const e = new Error(`${method} ${p} → ${r.status}: ${msg}`)
      e.status = r.status
      throw e
    }
    return json
  }
  throw new Error(`${method} ${p}: rate limited, try again in a minute`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function makeSql({ ref, token, dbUrl }) {
  if (dbUrl) {
    let pg
    try { pg = (await import('pg')).default } catch { die('The "pg" package is missing. Run `npm install` first.') }
    const client = new pg.Client({ connectionString: dbUrl, ssl: /localhost|127\.0\.0\.1/.test(dbUrl) ? false : { rejectUnauthorized: false } })
    await client.connect().catch((e) => die(`Could not connect to the database: ${e.message}`))
    return { run: async (q) => (await client.query(q)).rows ?? [], close: () => client.end() }
  }
  return {
    // the API occasionally needs a moment right after a project comes up
    run: async (q) => {
      for (let i = 0; ; i++) {
        try { const r = await mgmt('POST', `/v1/projects/${ref}/database/query`, { query: q }, token); return Array.isArray(r) ? r : [] }
        catch (e) { if (i >= 6 || (e.status && e.status < 500 && e.status !== 404)) throw e; await sleep(4000) }
      }
    },
    close: () => {},
  }
}

/* ---------- migrations ---------- */
const files = () => fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()
const BASELINE_BEFORE = '20261204' // installs older than the open-source release already contain everything before this

async function migrate(sql) {
  await sql.run('create schema if not exists private; create table if not exists private.hq_migrations (name text primary key, applied_at timestamptz not null default now());')
  const done = new Set((await sql.run('select name from private.hq_migrations')).map((r) => r.name))
  const all = files()
  if (done.size === 0) {
    const existing = await sql.run("select to_regclass('public.profiles') as t")
    if (existing[0]?.t) {
      // an install that predates this tool: record what it already has, then apply only what is new
      for (const f of all.filter((x) => x < BASELINE_BEFORE)) done.add(f)
      const vals = [...done].map((n) => `('${n}')`).join(',')
      await sql.run(`insert into private.hq_migrations(name) values ${vals} on conflict do nothing`)
      warn('Found an existing Cowork HQ database; keeping it and applying only what is new.')
    }
  }
  const todo = all.filter((f) => !done.has(f))
  if (!todo.length) return ok('Database is up to date.')
  for (const f of todo) {
    const body = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8')
    try {
      await sql.run(`begin;\n${body}\ninsert into private.hq_migrations(name) values ('${f}');\ncommit;`)
    } catch (e) {
      try { await sql.run('rollback') } catch { /* nothing open */ }
      die(`Migration ${f} failed:\n  ${e.message}\nNothing after it was applied. Fix the problem and run the setup again; finished migrations are skipped.`)
    }
    ok(f)
  }
}

/* ---------- env file ---------- */
function writeEnv(vars) {
  let cur = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : ''
  for (const [k, v] of Object.entries(vars)) {
    const line = `${k}=${v}`
    cur = new RegExp(`^${k}=.*$`, 'm').test(cur) ? cur.replace(new RegExp(`^${k}=.*$`, 'm'), line) : cur + (cur && !cur.endsWith('\n') ? '\n' : '') + line + '\n'
  }
  fs.writeFileSync(ENV_FILE, cur)
}
function readEnv() {
  if (!fs.existsSync(ENV_FILE)) return {}
  return Object.fromEntries(fs.readFileSync(ENV_FILE, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
}

/* ---------- main ---------- */
async function main() {
  say(c(1, '\nCowork HQ setup'))
  say(c(2, 'Creates your own free Supabase database, installs the tables, and connects this app to it.'))

  const env = readEnv()
  let url = arg['api-url'], key = arg.key, ref = arg.ref || (arg.migrate ? env.SUPABASE_PROJECT_REF : undefined)
  const dbUrl = arg['db-url'] || process.env.DATABASE_URL_SETUP
  let token = arg.token || process.env.SUPABASE_ACCESS_TOKEN

  if (dbUrl) {
    if (!arg.migrate && (!url || !key)) die('With --db-url, also pass --api-url (your project API address) and --key (the publishable key).')
    step('Installing the database')
    const sql = await makeSql({ dbUrl })
    await migrate(sql)
    const code = (await sql.run("select value from private.settings where key='invite_code'"))[0]?.value
    await sql.close()
    if (url && key) writeEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key })
    return finish({ url, code })
  }

  if (!token) {
    if (!interactive) die('Pass a Supabase access token with --token or the SUPABASE_ACCESS_TOKEN environment variable.')
    say('\n  You need a Supabase access token (free account is fine). Make one here:')
    say(`  ${c(36, 'https://supabase.com/dashboard/account/tokens')}  ${c(2, '(name it anything, copy the sbp_… value)')}`)
    token = await ask('Paste it here:')
  }
  if (!token) die('No token given.')

  step('Checking your Supabase account')
  const projects = await mgmt('GET', '/v1/projects', null, token).catch((e) => die(e.status === 401 ? 'That token was not accepted. Make a new one and try again.' : e.message))
  ok(`Signed in (${projects.length} existing project${projects.length === 1 ? '' : 's'}).`)

  if (!ref) {
    let useNew = arg.new === true
    if (!useNew && !arg.ref) {
      const pick = projects.length && interactive
        ? await choose('What do you want to do?', ['new', 'existing'], (x) => (x === 'new' ? 'Create a new Supabase project for Cowork HQ (recommended)' : 'Use one of my existing projects'))
        : 'new'
      useNew = pick === 'new'
    }
    if (useNew) {
      const orgs = await mgmt('GET', '/v1/organizations', null, token)
      if (!orgs.length) die('Your Supabase account has no organization. Create one at supabase.com/dashboard first.')
      const org = arg.org ? orgs.find((o) => o.slug === arg.org || o.id === arg.org) : await choose('Which organization?', orgs, (o) => `${o.name} (${o.slug})`)
      if (!org) die(`Organization "${arg.org}" not found.`)
      const name = arg.name && arg.name !== true ? arg.name : await ask('Project name:', 'cowork-hq')
      const region = arg.region || (interactive ? await choose('Which region is closest to your team?', REGIONS, (r) => r) : 'us-east-1')
      const pass = crypto.randomBytes(18).toString('base64url')
      step(`Creating the project "${name}" (takes about a minute)`)
      let made
      try {
        made = await mgmt('POST', '/v1/projects', { name, organization_slug: org.slug, db_pass: pass, region }, token)
      } catch (e) {
        if (e.status === 402) die('Supabase says this needs a paid plan (free accounts include two projects). Delete or pause one, or pick a project you already have with --ref.')
        die(e.message)
      }
      ref = made.ref
      ok(`Project ${ref} created.`)
      say(c(2, `  Database password (save it somewhere safe, the app does not need it): ${pass}`))
      for (let i = 0; i < 90; i++) {
        const p = await mgmt('GET', `/v1/projects/${ref}`, null, token).catch(() => null)
        if (p?.status === 'ACTIVE_HEALTHY') break
        if (p?.status === 'INIT_FAILED') die('Supabase could not start the project. Check the dashboard.')
        await sleep(5000)
      }
      ok('Project is running.')
    } else {
      const p = arg.ref ? projects.find((x) => x.id === arg.ref || x.ref === arg.ref) : await choose('Which project?', projects, (x) => `${x.name} (${x.ref || x.id}, ${x.region})`)
      if (!p) die(`Project "${arg.ref}" not found in your account.`)
      ref = p.ref || p.id
      if (p.status && p.status !== 'ACTIVE_HEALTHY') die(`That project is ${p.status}. Resume it in the dashboard and run setup again.`)
    }
  }

  step('Installing the database')
  const sql = await makeSql({ ref, token })
  await migrate(sql)

  step('Configuring sign-in')
  const siteUrl = arg['site-url'] && arg['site-url'] !== true ? arg['site-url'] : undefined
  try {
    await mgmt('PATCH', `/v1/projects/${ref}/config/auth`, { mailer_autoconfirm: true, disable_signup: false, ...(siteUrl ? { site_url: siteUrl } : {}) }, token)
    ok('Email confirmation off (the invite code is the gate). Sign-up open to people with the code.')
  } catch (e) {
    warn(`Could not change sign-in settings (${e.message}). In the Supabase dashboard open Authentication, Sign In / Providers, Email, and turn off "Confirm email".`)
  }

  step('Connecting the app')
  url = `https://${ref}.supabase.co`
  if (!key) {
    let keys = await mgmt('GET', `/v1/projects/${ref}/api-keys`, null, token)
    let k = keys.find((x) => x.type === 'publishable' && x.api_key) || keys.find((x) => x.name === 'anon' && x.api_key)
    if (!k) { keys = await mgmt('GET', `/v1/projects/${ref}/api-keys?reveal=true`, null, token); k = keys.find((x) => x.type === 'publishable' && x.api_key) || keys.find((x) => x.name === 'anon' && x.api_key) }
    if (!k) die('Could not read the project\'s publishable key. Copy it from Project Settings, API Keys, and add it to .env.local as VITE_SUPABASE_PUBLISHABLE_KEY.')
    key = k.api_key
  }
  writeEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_PROJECT_REF: ref })
  ok('Wrote .env.local')
  const code = (await sql.run("select value from private.settings where key='invite_code'"))[0]?.value
  await sql.close()
  finish({ url, code, key })
}

function finish({ url, code, key }) {
  say(`\n${c(32, '✔ Done.')}`)
  say(`\n  ${c(1, 'Your team invite code:')} ${c(36, code || '(run the setup again to read it)')}`)
  say(c(2, '  The first person to sign up with it becomes the admin. Later, the admin can see or change it in Settings.\n'))
  say(c(1, '  Try it now'))
  say('    npm run dev          then open http://localhost:5173 and choose "Join with an invite code"\n')
  say(c(1, '  Put it online (free)'))
  say('    Vercel:  import this repo, and add these two environment variables:')
  say(`      VITE_SUPABASE_URL=${url || '…'}`)
  say(`      VITE_SUPABASE_PUBLISHABLE_KEY=${key || '(from .env.local)'}`)
  say('    Cloudflare Pages / Netlify work too: build command "npm run build", output folder "dist", same two variables.\n')
  rl?.close()
}

main().catch((e) => die(e.message)).finally(() => rl?.close())
