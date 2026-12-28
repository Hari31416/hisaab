# Hisaab

A small Splitwise-style app for friends. INR only.

Split by amount, percent or shares, settle up in the fewest payments, search and chart spending, and export it as CSV.

One Cloudflare Worker serves the Hono API and the React app. D1 holds the data. A nightly job copies it to R2.

## Run locally

Needs Node 22+ and pnpm.

```sh
pnpm run setup   # creates .dev.vars with an admin key, installs, creates the local database
pnpm dev         # http://localhost:5173
```

Open `/setup` and enter the `ADMIN_KEY` from `.dev.vars` and your name.
`pnpm check` runs the type check, tests and build.

## How sign-in works

There are no passwords.

- The admin signs in with `ADMIN_KEY`. The same key works again if the session is lost.
- Under People, the admin creates an invite link for each friend. It works once and expires after 6 hours.
- A browser stays signed in for a year. For a second device, anyone can create a one-hour link for themselves.
- Someone who loses access gets a new link from the admin, and keeps their history.

Members of a group can rename it, add, edit and delete any entry in it, and add anyone who has been invited to the app.

## Deploy

```sh
pnpm wrangler login
pnpm wrangler d1 create hisaab --location apac    # put the printed database_id in wrangler.jsonc
pnpm wrangler r2 bucket create hisaab-backups     # R2 must be enabled in the dashboard first
openssl rand -hex 32                              # save this in your password manager
pnpm wrangler secret put ADMIN_KEY                # paste it here
pnpm run deploy                                   # checks, migrates, then deploys
```

Set the hostname under `routes` in `wrangler.jsonc` first, or remove `routes` to use only the `workers.dev` address. The domain must be a zone in the same Cloudflare account. The deploy creates the DNS record and certificate.

## Backups

- D1 Time Travel restores to any minute in the last 7 days: `pnpm wrangler d1 time-travel restore hisaab --timestamp=...`
- A JSON copy goes to R2 every night at 3:00 AM IST and is kept for 90 days. It has no sessions or links, so everyone needs a new link after restoring from it.

To restore a JSON copy into a new, empty, migrated database:

```sh
pnpm wrangler r2 object get hisaab-backups/backups/2026-12-28.json --file backup.json --remote
node scripts/backup-to-sql.mjs backup.json > restore.sql
pnpm wrangler d1 execute DB --remote --file restore.sql
```
