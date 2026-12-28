# Workout log

A workout logger with Google sign-in. Each person gets a private log that also works offline.
Plain HTML and JavaScript, with Supabase for sign-in and the Postgres database. There is no build step.

## Put it online

You need a Supabase account, a Google account and a GitHub account. Supabase doesn't host web pages, so GitHub Pages does that part.
Below, `SITE` is your app's address, for example `https://horeaolar.github.io/workout-log/`.

1. **Supabase project.** Create one at https://supabase.com/dashboard, in a European region.
2. **Database.** Already set up in the project `sszqxvwxuvgjaoyvnaab`. For a different project, open the SQL Editor, paste all of `supabase/migrations/20261227170800_workout_log.sql` and run it once.
3. **Google.** In https://console.cloud.google.com open *Google Auth Platform* and fill in Branding and Audience (External). Under Clients create one of type **Web application**:
   - Authorized JavaScript origins: only the first part of SITE, `https://horeaolar.github.io`
   - Authorized redirect URIs: the callback URL shown on Supabase's Google provider page, `https://sszqxvwxuvgjaoyvnaab.supabase.co/auth/v1/callback`

   While the Audience page says *Testing*, only the test users you list there can sign in. Publish it when you want to open the app to others.
4. **Connect the two.** In Supabase, under Authentication:
   - Providers > Google: turn it on and paste Google's client ID and secret
   - URL Configuration: set both the Site URL and a Redirect URL to SITE, with the slash at the end
5. **Two files to edit.**
   - `public/config.js`: already filled in with the project URL and **publishable** key. These are meant to be public. The secret key never goes in this project.
   - `public/privacy.html`: replace `YOUR-EMAIL` (it appears twice).
6. **GitHub.** Create a repository called `workout-log`, choose Settings > Pages > Source: **GitHub Actions**, then push this folder to `main`. The included workflow runs the tests and only then deploys. On GitHub's free plan the repository must be public.

Anyone with a Google account who has the link can sign up.

Supabase pauses free projects after about a week without activity. Data is kept, but nobody can sign in or sync until you resume the project from the dashboard. Paid plans don't pause.

## Bring over your existing workouts

In the version inside Claude: Calendar > **Copy everything as CSV**.
In this app: Account > **Paste copied workouts**. Doing it twice doesn't create duplicates.

## Work on it

    npm install
    npm test      # runs the migration in an in-memory Postgres and checks who can reach what
    npm start     # serves the app at http://localhost:3000

To sign in locally, add `http://localhost:3000/` to Supabase's Redirect URLs.

| File | What it does |
| --- | --- |
| `public/index.html` | Screens and styles |
| `public/app.js` | Logging, history, progress, Strava files, CSV |
| `public/backend.js` | Sign-in, the copy on the device, and syncing |
| `public/sw.js` | Lets the app open offline |
| `supabase/migrations/` | The table, its privacy rules and account deletion |
| `test/database.test.mjs` | Tests for those rules |

How syncing works: each set is saved on the device first and marked as unsent, then sent to the `sets` table. Every device asks for rows changed since its last check. If two devices change the same set, the last one to sync wins. Deleted sets stay as rows marked `deleted` so that other devices find out.

## Not included

Automatic Strava uploads. They need a Supabase Edge Function to keep the Strava secret safe, and a Strava API app.
