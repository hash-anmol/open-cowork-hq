# Security

Cowork HQ is built for one trusted team per installation. Everyone who joins with your invite code can read and edit the team's tasks, goals, ideas, boards and chat. Only give the code to people you trust, and change it (Settings, Your team, New code) when someone leaves.

- The browser only ever holds Supabase's **publishable** key. Never put a `service_role` or secret key in this app or in `.env.local`.
- Row-level security is on for every table. Admin actions (see the invite code, remove a member) run as database functions that check the caller is the admin.
- Found a vulnerability? Please open a private security advisory on GitHub (Security tab, "Report a vulnerability") instead of a public issue.
