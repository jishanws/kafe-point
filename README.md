# KafePoint — An In-Café E-Commerce Order Tracking & Review System

> **Course:** Database Management Systems (DBMS) Lab Mini Project — **Group 2**  
> **Assigned Topic:** E-Commerce Order Tracking & Review System (*Retail & E-Commerce*)

KafePoint is a simplified, practical in-café digital ordering, live preparation tracking, and verified customer review platform designed for a Bangladeshi specialty café workflow (**৳ BDT**, **Dine-In Table # / Counter Takeaway**, **bKash / Nagad / Card / Cash at Counter**).

---

## Project Structure

```text
kafepoint/
├── sql/
│   ├── 01_schema.sql                     # 8 normalized 3NF tables + PK/FK/CHECK/UNIQUE
│   ├── 02_seed_data.sql                  # 20+ realistic Bangladeshi records in every table
│   ├── 03_database_features.sql          # One view, one trigger, and one procedure
│   ├── 04_queries_ep4_roles.sql          # Course queries and EP4 analysis
│   ├── 05_inventory_tracking_migration.sql # Add optional stock tracking to an existing DB
│   └── 07_rename_legacy_database.sql    # Rename the old database and demo email domain
├── deliverables/
│   ├── kafepoint_complete.sql               # Single combined SQL script for submission
│   ├── kafepoint_schema.mwb                  # MySQL Workbench EER model (8 tables + relationships)
│   ├── KafePoint_Project_Report.pdf         # Max 6-page academic report (EP1, EP2, EP4)
│   └── screenshots/                      # Live menu and EP4 analytics screenshots
├── docs/
│   ├── ER_AND_NORMALIZATION.md           # ER diagram, cardinalities & 1NF -> 3NF proof
│   ├── DATABASE_GUIDE.md                 # Plain-language explanation of each SQL file and block
│   ├── VIVA_GUIDE.md                     # Line-by-line code & SQL explanation for Viva
│   └── REPORT.html                       # Print-ready HTML source for the PDF report
├── public/
│   ├── index.html                        # Minimal single-page tabbed UI
│   ├── styles.css                        # Warm café aesthetic
│   └── app.js                            # Plain vanilla JS frontend
├── api/index.js                          # Vercel serverless entry point
├── db.js                                 # MySQL2 connection pool
├── server.js                             # Express API server
├── vercel.json                           # Vercel routing config
└── package.json
```

---

## Quick Start (Local Run)

For a plain-language explanation of the tables and SQL behavior, see
[`docs/DATABASE_GUIDE.md`](docs/DATABASE_GUIDE.md). It explains the SQL blocks
without changing their behavior or sample data.

### 1. Load the Database in MySQL 8.0 / MySQL Workbench
1. Open **MySQL Workbench** and connect to your local MySQL 8.0+ server.
2. Run the scripts in order (`01_schema.sql` → `02_seed_data.sql` → `03_database_features.sql`), **or** execute `deliverables/kafepoint_complete.sql` directly (`File → Open SQL Script` → Execute).
3. Run `04_queries_ep4_roles.sql` to capture query result screenshots for your submission folder.

**Caution:** `01_schema.sql` drops and recreates `kafepoint_db`. The `npm run db:init` command does the same. If you already have project data, skip initialization and run `npm run db:verify` followed by `npm start`.

For an existing database, apply `sql/05_inventory_tracking_migration.sql` once to add optional stock tracking without resetting order or catalog data.
For an existing database with its previous name, select it in MySQL Workbench and run `sql/07_rename_legacy_database.sql`, then `sql/03_database_features.sql`. This moves the existing tables and updates demo emails without rebuilding the data.

### 2. Open the `.mwb` ER Diagram File in MySQL Workbench
Open `deliverables/kafepoint_schema.mwb` in MySQL Workbench. It contains the eight project tables, their columns, primary and unique indexes, and foreign-key relationships. If you change the schema, use **Database → Reverse Engineer...** (`Ctrl+R`) to regenerate the model from `kafepoint_db`.

### 3. Run the Node.js Web App Locally
```bash
npm install
cp .env.example .env   # Edit DB_USER / DB_PASSWORD if needed
npm run db:init        # Creates the schema and loads sample data and database features
npm run db:verify      # Verifies table row counts and API endpoints
npm start
```
Open `http://localhost:3000` in your browser.  
Use **Sign In / Demo** to choose one of four customer accounts (**Wahid Sadik**, **Neela Akter**, **Tulshi Das Ghosh**, or **Riyajul Jannat**) or the **ChaGunjan** admin account. Place an order as a customer; switching to the admin opens the active order queue. Advance the order through **Preparing → Ready → Completed**, then switch back to that customer to post a verified review.

The live UI captures are in `deliverables/screenshots/`. The PDF source is `docs/REPORT.html`; regenerate it with Chromium using:

```bash
chromium --headless --no-sandbox --disable-gpu \
  --print-to-pdf=deliverables/KafePoint_Project_Report.pdf \
  "file://$PWD/docs/REPORT.html"
```

---

## Deploying a Demo to Vercel
The customer menu has a canonical café URL at `/cafes/chagunjan`; `/` redirects there. The Express application is exported from `server.js`, and Vercel serves files in `public/` through its CDN.

1. Create a **separate cloud MySQL database** for the hosted demo (for example, Aiven or TiDB Cloud). Do not expose the local Podman database or reuse its credentials. For a fresh database, apply `sql/01_schema.sql`, `sql/02_seed_data.sql`, and `sql/03_database_features.sql` in that order. For an existing database with its previous name, select it in MySQL Workbench and run `sql/07_rename_legacy_database.sql`, then `sql/03_database_features.sql`. Set Vercel's `DB_NAME` to `kafepoint_db` after migration.
2. Push the project to GitHub and import the repository in Vercel. Vercel detects the root Express app; keep the project root at the repository root.
3. Configure these Vercel environment variables for **Production, Preview, and Development** as needed:
   - `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME=kafepoint_db`
   - `DB_SSL=true`; optionally set `DB_SSL_CA` to the provider's CA certificate when required
   - `SESSION_SECRET` to a unique random value of at least 32 bytes (for example, generate one with `openssl rand -hex 32`)
   - `ENABLE_DEMO_LOGIN=false` for production by default
   - For a course demo database containing only seeded demo data, optionally set `ENABLE_DEMO_LOGIN=true` and `DEMO_LOGIN_PASSWORD` to a private value of at least 8 characters. Share the access code only with demo participants; it grants access to the seeded customer and admin accounts. Disable it after the demonstration.
4. Deploy. Production startup fails closed if database TLS or required database/session settings are missing. New account passwords are stored as scrypt hashes. Legacy seeded plaintext-password accounts and password-free demo sign-in are accepted only outside production by default.
5. To create the hosted café admin, register a real account and promote that account's `role` to `admin` in the hosted database.

Never run `npm run db:init` against a live database; it drops and recreates the schema. Keep `.env` local and private. The checked-in `.env.example` contains placeholders only.
