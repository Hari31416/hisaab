# Working in this repo

- `worker/` is the API, `web/src/` the React app, `shared/` the code both use, `migrations/` the schema.
- The app runs on Cloudflare and on a VM. `server/` wraps the API for the VM and must not repeat its logic. `server/d1.ts` has only the D1 methods `worker/` uses, so extend it when `worker/` needs another one.
- A new setting or binding must work in both: `wrangler.jsonc`, and `server/config.ts`, `compose.yaml` and `.env.example`.
- Keep the headers in `web/public/_headers` and `server/app.ts` the same.
- Money is integer paise everywhere. Convert only at the edges, with `parseDecimal`, `toDecimal` and `formatPaise`.
- Balances are always computed from expenses and settlements. Do not store them.
- Each trip to D1 is slow, so put reads for one request in one batch. `GET /home`, `GET /spending` and `GET /groups/:id` check the session in that batch, through `readSignedIn`.
- Every other group route must call `requireMember`. Add outsider cases to `test/api.test.ts` for new routes.
- The free plan allows 10 ms CPU per request, so do not add password hashing.
- Add a new migration for schema changes. Never edit an applied one. New tables also go in `BACKUP_TABLES`.
- To add an expense category, edit `shared/categories.ts` and `CATEGORY_INFO`. It needs no migration.
- Run `pnpm check` before finishing.
