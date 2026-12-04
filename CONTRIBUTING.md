# Contributing

Thanks for helping. The short version:

```bash
git clone <your fork> && cd open-cowork-hq
npm install
npm run setup     # makes a free Supabase project for development
npm run dev
```

- Run `npm run lint` and `npm run build` before opening a pull request. CI runs the same.
- Database changes are new files in `supabase/migrations/`, named `YYYYMMDD_short_name.sql`, and must be safe to run once on a fresh database and on an existing one. Never edit a migration that has shipped. `npm run db:migrate` applies new ones.
- Keep it free to run: no paid services in the default setup, and anything optional (like the call relay) must degrade gracefully when not configured.
