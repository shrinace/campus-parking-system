# Demo Payment System

> **DEMO PAYMENT – NO REAL MONEY TRANSFERRED.** No payment gateway, bank, UPI app or card network is contacted.
> No card number, UPI PIN, OTP or payment password is asked for, sent or stored.

## 1. Upgrade your existing installation (Windows, Command Prompt)

Use **Command Prompt** (cmd), not PowerShell. If `mysql` is "not recognized", first run:
`set PATH=%PATH%;C:\Program Files\MySQL\MySQL Server 8.0\bin` (adjust to your MySQL folder).

1. Stop the old server (`Ctrl+C`).
2. Unzip the new project into a **new folder**. Keep the old folder as a fallback.
3. In the new folder:

```bat
cd campus-parking-system

:: back up your database first
mysqldump -u root -p --single-transaction --result-file=backup_before_payments.sql campus_parking

cd backend

:: reuse your old settings (change the path to your old folder)
copy "C:\path\to\OLD\campus-parking-system\backend\.env" .env

npm install
npm run db:migrate
npm start
```

4. Open http://localhost:3000 and press `Ctrl+F5` once so the browser loads the new files.

**Do not run `npm run db:setup`** on your existing database: it drops the tables.

No new npm packages are needed.

### Fresh installation (no database yet)

```bat
cd campus-parking-system\backend
npm install
copy .env.example .env
notepad .env
npm run db:setup
npm start
```

In `.env` set `DB_PASSWORD` and `JWT_SECRET` (see README.md). `db:setup` already includes the payment table.

## 2. SQL migration

File: `database/migrations/001_demo_payments.sql`

* Creates **one** new table, `payment_transactions`, with `CREATE TABLE IF NOT EXISTS`.
* Does not alter, drop, update or delete any existing table or row. Safe to run twice.
* `npm run db:migrate` applies it to the database named in `.env`.

Manual alternative (from the project folder):

```bat
mysql -u root -p campus_parking < database\migrations\001_demo_payments.sql
```

If the table is missing, the server stops at start-up and tells you to run the migration.

## 3. Demo testing instructions

| Role | Sign in (sample accounts, unless you changed them) |
|---|---|
| Admin (Admin tab) | `admin@campus.edu` / `Admin@123` |
| User | `aisha@campus.edu` / `User@123` (also `sharma@`, `imran@`, `guest@campus.edu`) |

Tip: use a normal window for the admin and a private (Incognito) window for the user, so both stay signed in.
If a user has nothing to pay, sign in as admin and use **Vehicle Entry** to park one of their vehicles.

**A. Pay while parked (success)**
1. User → **Payments**. The session card shows entry time, duration, rate, fee and status *Pending*.
2. **Pay Now** → pick UPI, PhonePe, Google Pay or Card.
3. Check amount, method and demo transaction ID → **Confirm Demo Payment**.
4. After about 1.6 seconds: *Payment Successful*. The vehicle is checked out and the bay becomes free.
5. **View Receipt** → **Print / Save PDF** (choose "Save as PDF") or **Download** (an `.html` file).

**B. Failed payment** — on the confirmation screen tick **Simulate a failed payment**. Status becomes *Failed*, nothing is paid, the vehicle stays parked. **Try Again** starts a new transaction ID.

**C. Exit first, pay later** — Admin → **Vehicle Exit** → **Checkout** → **Exit · User Pays Online**. The user then pays the final fee from **Payments**.

**D. Counter payment (as before)** — **Confirm Exit & Pay** records cash immediately. It appears in both histories as *Cash (counter)* with an ID like `CTR-000004`.

**E. Admin** → **Payments**: filter by date, user and status; check the totals; open receipts; use **Collect cash** if a user who already left pays at the counter.

**F. Duplicate prevention** — open the same user in two tabs, open the confirmation screen in both, confirm in one, then the other. The second is refused.

**G. Access restriction** — while signed in as a user, open http://localhost:3000/api/payments → *403, no permission*. Opening `admin.html` sends you back to the user page.

**H. Mobile** — in Chrome press `F12`, then `Ctrl+Shift+M`, and choose a phone size.

## 4. Automated tests

```bat
cd backend
npm run test:logic
```

`test:logic` needs no database. The two end-to-end suites **add test users, vehicles, sessions and payments**, so run them on a copy:

```bat
:: window 1, inside the backend folder
mysqldump -u root -p --single-transaction --result-file=copy.sql campus_parking
mysql -u root -p -e "CREATE DATABASE campus_parking_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mysql -u root -p campus_parking_test -e "source copy.sql"
notepad .env
:: set DB_NAME=campus_parking_test, save, then:
npm run db:migrate
npm start

:: window 2, inside the backend folder
npm run test:api
npm run test:payments
```

Afterwards set `DB_NAME=campus_parking` again and restart.

* Both suites sign in as `admin@campus.edu` / `Admin@123`. If you changed that password, `test:payments` accepts `set ADMIN_PASSWORD=yourpassword`; `test:api` has it written in the script.
* Login/registration is limited to 20 attempts per 15 minutes. If you see `429`, restart the server.
* They need a few free four-wheeler bays.

## 5. How the demo payment system works

### Two tables
| Table | Meaning |
|---|---|
| `payments` (existing) | Money collected. One row per parking session. Revenue reports still read this. |
| `payment_transactions` (new) | Each online demo attempt: `pending`, `successful` or `failed`, with its transaction ID. |

### Flow
1. **Pay Now → choose method.** `POST /api/payments/initiate` sends only the session and method. The server checks ownership, calculates the fee and creates a *pending* transaction (`DEMO-YYYYMMDD-XXXXXXXXXXXX`). Closing and reopening reuses it.
2. **Confirm.** The browser shows the processing animation and calls `POST /api/payments/:id/confirm`.
3. The server, inside one MySQL transaction, locks the parking session, recalculates the fee, checks that it is unpaid, records the exit if the vehicle is still parked, inserts into `payments` and marks the transaction *successful*. If any step fails, all of it is rolled back.

PhonePe and Google Pay are stored in `payments` as `upi` (both are UPI apps); the exact choice is kept in `payment_transactions`.

### Rules enforced by the server
| Rule | How |
|---|---|
| Amount cannot be chosen by the browser | The fee comes from entry/exit time and the zone rate. An amount sent with *confirm* is only compared; a mismatch marks the attempt *failed*. |
| Fee grows while the confirmation screen is open | Nothing is charged; the new amount is shown for a second confirmation. |
| No duplicate payment | Session row lock, plus UNIQUE keys: one `payments` row, one pending and one successful transaction per session. |
| Login required | The existing JWT cookie and CSRF header protect all payment APIs. |
| Privacy | Users see and pay only their own sessions. Only admins list all payments. Receipts: owner or admin. |

### Status meanings
* **Pending** — a fee is due, or a payment was started but not confirmed.
* **Successful** — paid (online demo or counter). A receipt is available.
* **Failed** — simulated failure, rejected amount, or an open attempt closed because the fee was paid at the counter.

## 6. Behaviour changes to know about

* **Paying while parked ends the parking session** (records the exit and frees the bay). This keeps one fee and one payment per session. Before this, only the admin could check a vehicle out.
* The admin checkout window has a new **Exit · User Pays Online** button. **Confirm Exit & Pay** works as before.
* Unpaid exits are not counted as revenue until paid. A user with unpaid fees cannot be removed.
* "Exits Today" counts all exits; the Reports card "completed sessions" is now labelled "paid sessions".
* Small mobile fix: the sidebar menu icons were hidden on narrow screens and are now visible.

## 7. Files

**New**
* `DEMO_PAYMENTS.md`
* `database/migrations/001_demo_payments.sql`
* `backend/controllers/paymentController.js`
* `backend/models/paymentModel.js`
* `backend/routes/paymentRoutes.js`
* `backend/utils/payment.js`
* `backend/scripts/migrate.js`
* `backend/scripts/payment-test.js`
* `frontend/payments-common.js`
* `frontend/user-payments.js`
* `frontend/admin-payments.js`
* `frontend/payments.css`

**Modified**
* `README.md` — pointers to this guide, upgrade warning
* `database/schema.sql` — includes the new table for fresh installs
* `backend/package.json` — `db:migrate`, `test:payments`
* `backend/server.js` — payment routes, missing-table message
* `backend/middleware/error.js` — duplicate messages, error code
* `backend/models/sessionModel.js` — shared close-session logic, pay-later checkout
* `backend/models/reportModel.js` — exit count includes unpaid exits
* `backend/models/userModel.js` — block removal while fees are unpaid
* `backend/controllers/sessionController.js` — accepts `later`
* `backend/controllers/dashboardController.js` — "paid" total excludes unpaid
* `backend/scripts/test-logic.js` — 5 payment unit tests added
* `frontend/common.js` — checkout option, error code
* `frontend/user.html`, `frontend/user.js` — Payments section, Pay Now banner
* `frontend/admin.html`, `frontend/admin.js` — Payments section, pay-later button

All other files are unchanged. Login, registration, `.env.example`, `seed.sql`, `style.css` and `smoke-test.js` were not edited.
