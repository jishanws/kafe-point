# KafePoint Project Notes

For the current Vercel deployment status and next steps, read `SESSION_HANDOFF.md`.

## User preferences

- Treat this as an ongoing project. Continue from the current workspace state and complete the requested work instead of stopping at a partial suggestion.
- Keep the customer experience simple and easy to explain in a project demonstration.
- Avoid unnecessary placeholder copy, fake demo orders, and clutter in user-facing flows.
- Run the app locally when asked, and verify the database-backed page is actually working before saying it is ready.
- Communicate briefly and plainly. Avoid asking for information already present in this file or the project.

## Project purpose and current demo

KafePoint is a DBMS course project for café ordering, order tracking, and verified customer reviews. The customer menu intentionally displays nine selected products in three categories; keep the larger catalog and coursework seed data intact unless the user asks otherwise.

Demo accounts:

- Customer: Wahid Sadik (`wahid@kafepoint.bd`)
- Customer: Neela Akter (`neela@kafepoint.bd`)
- Customer: Tulshi Das Ghosh (`tulshi@kafepoint.bd`)
- Customer: Riyajul Jannat (`riyajul@kafepoint.bd`)
- Café admin: ChaGunjan (`admin@kafepoint.bd`)

The normal walkthrough is: sign in as a customer, place an order, switch to ChaGunjan, advance it through **Preparing → Ready → Completed**, switch back to the same customer, then submit a rating and review. Admin login should open the active order queue; switching back to a customer should open their orders. Reviews are allowed only for completed orders containing the reviewed product, enforced by the database trigger.

## Local run and database

- App: `http://localhost:3000`; start it with `npm start` from this directory.
- MySQL runs in the existing Podman container named `kafepoint-mysql` (MySQL 8.0). Check `podman ps` and `GET /api/health` when the menu reports a database connection error.
- The app connects to `127.0.0.1:3306` using settings in `.env`. Keep `.env` private; never print or commit its credentials. It should remain mode `600`.
- The container uses a restart policy and the user `podman-restart.service` is enabled. If the database is stopped, start the existing container with `podman start kafepoint-mysql`.
- **Do not run `npm run db:init` or execute `sql/01_schema.sql` casually.** They drop and recreate `kafepoint_db`, erasing live data. Check before any destructive database reset.
- The SQL seed files are `sql/02_seed_data.sql` and `deliverables/kafepoint_complete.sql`; keep their demo account names in sync when editing them. The live database may need a separate update because it is not automatically rebuilt from these files.
- Product stock tracking is optional per item; drinks on the customer menu are untracked by default, while the two snacks track stock. Fresh setup uses `sql/01_schema.sql`, `sql/02_seed_data.sql`, then `sql/03_database_features.sql`. For the legacy database, run `sql/07_rename_legacy_database.sql`, then `sql/03_database_features.sql`; do not reset live data.

## Important implementation locations

- Frontend: `public/index.html`, `public/app.js`, `public/styles.css`
- API and order state transitions: `server.js`
- MySQL pool: `db.js`
- Seed and schema SQL: `sql/`
- Walkthrough: `docs/VIVA_GUIDE.md`
- Report source and PDF: `docs/REPORT.html`, `deliverables/KafePoint_Project_Report.pdf`

When changing account names, keep the demo buttons, seed SQL, report source/PDF, and walkthrough consistent. Preserve the assignment's data-volume requirements in the seeded tables.
