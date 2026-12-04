/** Shown instead of a blank page when the app has no Supabase project to talk to yet. */
export default function SetupNeeded() {
  return (
    <div className="auth">
      <div className="auth-card pop">
        <div className="brand big">
          <span className="eyes"><i /><i /></span> Cowork HQ
        </div>
        <h1>One step left: connect your database.</h1>
        <p className="muted">This copy of Cowork HQ is not connected to a Supabase project yet.</p>
        <ol className="setup-steps">
          <li>
            On your computer, in the project folder, run <code>npm run setup</code>. It creates the database and writes the settings for you.
          </li>
          <li>
            Hosting it on Vercel or Cloudflare? Add two environment variables, then redeploy:
            <br />
            <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>
          </li>
        </ol>
        <p className="muted small">The README walks through both.</p>
      </div>
    </div>
  )
}
