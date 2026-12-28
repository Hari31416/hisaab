# Working in this repo

- `worker/` is the API, `web/src/` the React app, `shared/` the code both use, `migrations/` the D1 schema.
- Money is integer paise everywhere. Convert only at the edges, with `parseDecimal`, `toDecimal` and `formatPaise`.
- Balances are always computed from expenses and settlements. Do not store them.
- Each trip to D1 is slow, so put reads for one request in one batch. `GET /home`, `GET /spending` and `GET /groups/:id` check the session in that batch, through `readSignedIn`.
- Every other group route must call `requireMember`. Add outsider cases to `test/api.test.ts` for new routes.
- The free plan allows 10 ms CPU per request, so do not add password hashing.
- Add a new migration for schema changes. Never edit an applied one. New tables also go in `BACKUP_TABLES`.
- To add an expense category, edit `shared/categories.ts` and `CATEGORY_INFO`. It needs no migration.
- Run `pnpm check` before finishing.
