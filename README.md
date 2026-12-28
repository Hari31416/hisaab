# Hisaab

Hisaab keeps track of who owes whom among friends, like Splitwise. You host it yourself, on Cloudflare's free plan or on any VM with Docker. Amounts are in Indian rupees only.

<p>
  <img src="docs/home.webp" width="250" alt="Home page with the total you get back, who pays whom, and groups">
  <img src="docs/group.webp" width="250" alt="A group with its balances and entries">
  <img src="docs/spending.webp" width="250" alt="Spending page with filters, totals and a chart by month">
</p>

- Split an expense equally, or by amount, percent or shares.
- Settle a group in as few payments as possible.
- Search entries by name, person, group or amount.
- See spending by month, category, group and person, for any dates, and export it as CSV.
- Invite friends with a link or QR code. Nobody needs a password or an email address.

## Choose where to run it

| | Cloudflare | VM |
|---|---|---|
| You need | A Cloudflare account | A machine with Docker, and a domain pointing at it |
| Cost | Free plan is enough for a group of friends | Whatever the VM costs |
| Database | D1 | One SQLite file |
| HTTPS | Automatic | Your own proxy, or the included Caddy |
| Daily backup | JSON file in R2 | Copy of the database on the same VM |

Both run the same app. The API is in `worker/`, and `server/` lets it run outside Cloudflare.

## Run it on a VM

You need Docker with Compose 2.20 or newer.

```sh
git clone https://github.com/Hari31416/hisaab.git
cd hisaab
cp .env.example .env && chmod 600 .env
openssl rand -hex 32         # use this as ADMIN_KEY, and save it in your password manager
nano .env                    # set PUBLIC_URL and ADMIN_KEY
docker compose up -d --build --wait
```

Do not clone into a folder that a web server publishes. `.env` holds the admin key.

The app now listens on `127.0.0.1:8787`, which only the VM itself can reach. Next, give it HTTPS in one of these two ways.

**Nothing else uses ports 80 and 443.** Point your domain at the VM and open both ports in its firewall. Many cloud providers, Oracle included, have a second firewall in their console. Then remove the `#` before `COMPOSE_PROFILES=caddy` in `.env` and run `docker compose up -d` again. Caddy gets the certificate.

**You already run nginx, Caddy or another proxy.** Forward your domain to `http://127.0.0.1:8787`. For nginx, with the certificate from Certbot:

```nginx
server {
    listen 80;
    server_name hisaab.example.com;

    location / {
        proxy_pass http://127.0.0.1:8787;
    }
}
```

For Caddy:

```
hisaab.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Open `https://<your domain>/setup`, then enter the admin key and your name.

### Settings

These go in `.env`. Run `docker compose up -d` after a change.

| Name | Default | Meaning |
|---|---|---|
| `PUBLIC_URL` | required | The address people open, such as `https://hisaab.example.com`. No path. Must be https, except for `localhost`. |
| `ADMIN_KEY` | required | What the admin signs in with. At least 32 characters. |
| `PORT` | `8787` | Port on the VM. |
| `BACKUP_DAYS` | `90` | How long to keep daily backups. |
| `COMPOSE_PROFILES` | empty | Set to `caddy` to start the included Caddy. |

If a value is wrong, the app does not start. `docker compose logs app` says which one.

To try it without a domain, set `PUBLIC_URL=http://localhost:8787` on the VM, run `ssh -L 8787:localhost:8787 <your vm>` on your computer, and open http://localhost:8787.

### Update

```sh
git pull
docker compose up -d --build --wait
```

If the new version changes the database, the app first saves a copy as `before-<migration>.db` next to the backups.

### Backups

The app copies its database once a day, and at startup if that day has no copy yet. The copies are on the same disk as the database, so also copy them to another machine now and then:

```sh
docker compose cp app:/data/backups ./backups
```

To restore one, use its date here. This replaces the current data.

```sh
docker compose stop app
docker compose run --rm app sh -c 'rm -f /data/hisaab.db-* && cp /data/backups/hisaab-2026-12-28.db /data/hisaab.db'
docker compose up -d
```

`docker compose down` keeps the data. `docker compose down -v` deletes it, backups included.

### Without Docker

You need Node 22.16 or newer and pnpm. Fill in `.env` as above, then:

```sh
pnpm install --frozen-lockfile
pnpm build && pnpm build:server
pnpm start
```

The data goes into `data/`, or the folder in `DATA_DIR`. Use systemd or similar to keep it running.

## Run it on Cloudflare

You need Node 22.16 or newer and pnpm. Turn on R2 in the Cloudflare dashboard first.

1. Install and create the database and the backup bucket:

   ```sh
   pnpm install --frozen-lockfile
   pnpm wrangler login
   pnpm wrangler d1 create hisaab --location apac
   pnpm wrangler r2 bucket create hisaab-backups
   ```

2. In `wrangler.jsonc`, replace `database_id` with the one printed above. Set `routes` to a domain in the same Cloudflare account, or remove `routes` to use only the `workers.dev` address. Cloudflare creates the DNS record and certificate.

3. Set the admin key and deploy:

   ```sh
   openssl rand -hex 32                  # save this in your password manager
   pnpm wrangler secret put ADMIN_KEY    # paste it here
   pnpm run deploy                       # runs the checks and migrations, then deploys
   ```

Open `/setup` on your address, then enter the admin key and your name. To update later, run `git pull` and `pnpm run deploy`.

### Backups

- D1 can go back to any minute in the last 7 days: `pnpm wrangler d1 time-travel restore hisaab --timestamp=...`
- A JSON copy goes to R2 every night at 3:00 AM IST and stays for 90 days. It has no sessions or links, so everyone needs a new link after a restore from it.

To restore a JSON copy into a new, empty, migrated database:

```sh
pnpm wrangler r2 object get hisaab-backups/backups/2026-12-28.json --file backup.json --remote
node scripts/backup-to-sql.mjs backup.json > restore.sql
pnpm wrangler d1 execute DB --remote --file restore.sql
```

### Move from Cloudflare to a VM

This replaces the data on the VM. Start the app there once, then export on your computer. It needs the `sqlite3` command.

```sh
pnpm wrangler d1 export DB --remote --output hisaab.sql
sqlite3 hisaab.db < hisaab.sql
scp hisaab.db <your vm>:hisaab/
```

On the VM, in the project folder:

```sh
docker compose stop app
docker compose run --rm -T app sh -c 'rm -f /data/hisaab.db-* && cat > /data/hisaab.db' < hisaab.db
docker compose up -d
```

Delete `hisaab.sql` and `hisaab.db` afterwards. If the domain stays the same, everyone stays signed in.

## How sign-in works

- The admin signs in at `/setup` with the admin key. The same key works again on a new device.
- Under People, the admin creates an invite link for each friend. It works once and expires after 6 hours. The friend confirms or changes their name when they join.
- Anyone can change their own name under People, and the admin can change anyone's.
- A browser stays signed in for a year. To add a second device, anyone can create a one-hour link for themselves.
- If someone loses access, the admin gives them a new link. Their history stays.

Any member of a group can rename it, change or delete its entries, and add anyone who has been invited to the app.

## Develop

```sh
pnpm run setup   # creates .dev.vars with an admin key, installs, creates the local database
pnpm dev         # http://localhost:5173
pnpm check       # types, tests and both builds
```

Open `/setup` and use the `ADMIN_KEY` from `.dev.vars`. The API tests run twice, on Cloudflare's runtime and on the VM's SQLite.

| Folder | Contents |
|---|---|
| `web/` | React app |
| `worker/` | API, used by both versions, and the Cloudflare entry point |
| `server/` | VM entry point: SQLite, migrations, backups and static files |
| `shared/` | Code used by the app and the API |
| `migrations/` | Database schema, used by both versions |

Made with Hono, React, Tailwind and SQLite. [AGENTS.md](AGENTS.md) has the rules for changing the code.

## Licence

[MIT](LICENSE)
