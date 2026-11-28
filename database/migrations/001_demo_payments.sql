-- Migration 001: DEMO PAYMENT SYSTEM (no real money is ever transferred)
--
-- SAFE TO RUN ON AN EXISTING DATABASE:
--   * it only CREATES one new table (IF NOT EXISTS);
--   * it does not drop, alter, update or delete any existing table or row;
--   * running it a second time does nothing.
--
-- Run it with:   cd backend  &&  npm run db:migrate
-- or manually:   mysql -u root -p campus_parking < database\migrations\001_demo_payments.sql
--
-- How it fits with the existing `payments` table:
--   payments              = money actually collected (one row per parking session, enforced by uq_pay_session)
--   payment_transactions  = every online DEMO attempt: pending, successful or failed

CREATE TABLE IF NOT EXISTS payment_transactions (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  transaction_id  VARCHAR(40) NOT NULL,                    -- DEMO-YYYYMMDD-XXXXXXXXXXXX
  session_id      INT UNSIGNED NOT NULL,
  user_id         INT UNSIGNED NOT NULL,                   -- who made the attempt (the vehicle owner)
  payment_id      INT UNSIGNED NULL,                       -- row in `payments`, set only on success
  method          ENUM('upi','phonepe','gpay','card') NOT NULL,
  amount          DECIMAL(10,2) NOT NULL,                  -- always calculated by the server
  status          ENUM('pending','successful','failed') NOT NULL DEFAULT 'pending',
  failure_reason  VARCHAR(200) NULL,
  created_at      DATETIME(3) NOT NULL,
  completed_at    DATETIME(3) NULL,
  -- NULL unless the row is in that state, so the UNIQUE keys allow at most
  -- ONE pending and ONE successful transaction per parking session.
  open_session_id INT UNSIGNED GENERATED ALWAYS AS (IF(status='pending',    session_id, NULL)) STORED,
  paid_session_id INT UNSIGNED GENERATED ALWAYS AS (IF(status='successful', session_id, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ptx_txn (transaction_id),
  UNIQUE KEY uq_ptx_open_session (open_session_id),
  UNIQUE KEY uq_ptx_paid_session (paid_session_id),
  UNIQUE KEY uq_ptx_payment (payment_id),
  KEY ix_ptx_session (session_id),
  KEY ix_ptx_user (user_id, created_at),
  KEY ix_ptx_status (status, created_at),
  CONSTRAINT fk_ptx_session FOREIGN KEY (session_id) REFERENCES parking_sessions(id),
  CONSTRAINT fk_ptx_user    FOREIGN KEY (user_id)    REFERENCES users(id),
  CONSTRAINT fk_ptx_payment FOREIGN KEY (payment_id) REFERENCES payments(id),
  CONSTRAINT ck_ptx_amount CHECK (amount > 0)
) ENGINE=InnoDB;
