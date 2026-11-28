# Smart Campus Parking Management System — Full-Stack

Express + MySQL + JWT (HttpOnly cookie) backend serving your original HTML/CSS/JS dashboards.
No browser storage is used for data: everything lives in MySQL (`campus_parking`).

```
campus-parking-system/
├── frontend/   index.html (sign in / register) · user.html · admin.html · common.js · user.js · admin.js · style.css
├── backend/    server.js · config/ · middleware/ · models/ · controllers/ · routes/ · utils/ · scripts/
└── database/   schema.sql · seed.sql
```
Express serves `frontend/` itself, so there is **one** URL: http://localhost:3000 (no CORS, cookies just work).

> **New: demo payment system** (no real money is transferred). See **[DEMO_PAYMENTS.md](DEMO_PAYMENTS.md)**.
> **Already have the database from the previous version?** Do **not** run `npm run db:setup` (it erases data). Run `npm run db:migrate` once, then `npm start`.

## Setup on Windows (VS Code)
1. **Node.js 18+** — install the LTS from https://nodejs.org, then check: `node -v`
2. **MySQL 8.0+** (required: row-level `FOR UPDATE OF`, CHECK constraints) — install *MySQL Community Server* + remember the root password.
3. In the VS Code terminal:
```
cd backend
npm install
copy .env.example .env
```
4. Edit `backend\.env`: set `DB_PASSWORD` and a random `JWT_SECRET` (generate one with
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
5. **Fresh install only** — create the database (drops/recreates the tables, loads sample data, sets sample passwords):
```
npm run db:setup
```
   *Manual alternative (cmd.exe, not PowerShell):* `mysql -u root -p < ..\database\schema.sql`, then `mysql -u root -p < ..\database\seed.sql`, then `npm run db:passwords`.
6. Start: `npm start` → open **http://localhost:3000**

| Account | Password |
|---|---|
| admin@campus.edu | Admin@123 |
| aisha@campus.edu · sharma@campus.edu · imran@campus.edu · guest@campus.edu | User@123 |

New users can self-register on the sign-in page; admins can also add users (email + initial password) in the Users tab. **Change the seed passwords before any real use.**

## Tests
```
npm run test:logic     # offline unit tests (fees, dates, ids, validation, serializers) — no DB needed
npm run test:api       # end-to-end against the running server + MySQL (start `npm start` first)
npm run test:payments  # demo payment tests, same requirements
```
`test:api` covers: auth + cookie flags, CSRF header, role/ownership checks, vehicle registration + duplicate plates, a **concurrent double-booking race**, reservations, auto-allocation, duplicate sessions, checkout + fee + payment, reservation→entry, reports, CSV, space admin, user removal. Both end-to-end suites **write test data into the connected database**, so use a test copy (see DEMO_PAYMENTS.md).

## API (all under `/api`, JSON, cookie auth; non-GET requests need header `X-Requested-With: fetch`)
| Module | Endpoints |
|---|---|
| Auth | `POST /auth/register` `POST /auth/login` `POST /auth/logout` `GET /auth/me` · `GET/PUT /auth/profile` |
| Users (admin; self for GET/PUT one) | `GET/POST /users` · `GET/PUT/DELETE /users/:id` |
| Vehicles (own; admin = all) | `GET/POST /vehicles` · `GET/PUT/DELETE /vehicles/:id` |
| Parking | `GET /zones` · `GET /spaces` · `GET /spaces/availability` · admin: `POST /spaces` · `PATCH /spaces/:id/status` · `DELETE /spaces/:id` |
| Reservations | `GET/POST /reservations` · `DELETE /reservations/:id` (cancel) · admin: `POST /reservations/:id/start` |
| Sessions | `GET /sessions` · `GET /sessions/:id/estimate` · admin: `POST /sessions/entry` (auto-allocates, or give `spaceId`) · `POST /sessions/:id/checkout` |
| Dashboard | `GET /dashboard/bootstrap` (what the pages load) · `/dashboard/admin` · `/dashboard/user` |
| Demo payments | user: `GET /payments/my` · `POST /payments/initiate` · `POST /payments/:txnId/confirm` · admin: `GET /payments?from&to&userId&status` · `POST /payments/collect` · owner/admin: `GET /payments/:txnId/receipt` |
| Reports (admin) | `GET /reports/summary` · `/daily?from&to` · `/monthly?year` · `/transactions` · `/export.csv` |

Ticket ids: `R…` reservation, `S…` parking session (a reservation that is started becomes an `S…` ticket).

## How the business rules are enforced
* **Double booking / one car per slot / duplicate sessions** — row locks (`SELECT … FOR UPDATE OF`) inside MySQL transactions *and* UNIQUE keys on generated "open-row" columns in `schema.sql`, so even a bug in the code cannot create duplicates.
* **One reservation per user**, vehicle-type ↔ zone-type matching, release of bays on checkout/cancel — enforced server-side.
* **Fee** = per started hour, minimum 1 hour × the zone's `hourly_rate` (₹10 two-wheeler / ₹20 four-wheeler by default); stored on the session; money collected is recorded in `payments` (at the counter, or by a successful demo payment).
* **Daily/monthly revenue** group `payments.paid_at` in campus time (`TZ_OFFSET_MINUTES`, default 330 = IST); all timestamps are stored in UTC.
* **Users see only their own records.** Other people's vehicles on the map are reduced to "Occupied/Reserved" on the server — plates/photos are never sent.
* Passwords: bcrypt (`bcryptjs`, same algorithm, no native build needed on Windows). JWT in an HttpOnly, SameSite=Strict cookie (`Secure` when `NODE_ENV=production`). Deleted users lose access immediately (account re-checked per request). Login/register are rate-limited. All SQL is parameterised.

## Notes / behaviour changes
* Users and vehicles are **soft-deleted** (history in reports is kept), same as the original app. Removed parking spaces likewise.
* New: admin can put a free bay into **Maintenance** (Parking Spaces tab); Reports tab gained daily & monthly revenue tables.
* Vehicle photos are stored as resized JPEG data-URLs in `vehicles.photo` (MEDIUMTEXT).
* Not included (not requested): password reset by email, refresh tokens, HTTPS setup. Use a reverse proxy with HTTPS for production.
