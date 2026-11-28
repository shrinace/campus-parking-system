-- Smart Campus Parking Management System — MySQL 8.x schema
-- Import:  mysql -u root -p < database/schema.sql   (or run: npm run db:setup  in /backend)
-- WARNING: this file DROPS the tables. It is for a FRESH install only.
--          To upgrade an existing database use:  npm run db:migrate
CREATE DATABASE IF NOT EXISTS campus_parking CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE campus_parking;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS payment_transactions, payments, parking_sessions, reservations, parking_spaces, parking_zones, vehicles, users;
SET FOREIGN_KEY_CHECKS = 1;

-- account_role = authorization (admin/user); category = the label shown in the UI
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  account_role  ENUM('admin','user') NOT NULL DEFAULT 'user',
  category      ENUM('Student','Faculty','Staff','Visitor') NOT NULL DEFAULT 'Student',
  contact       VARCHAR(100) NOT NULL DEFAULT '',
  is_active     TINYINT(1) NOT NULL DEFAULT 1,           -- soft delete keeps history intact
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_role_active (account_role, is_active)
) ENGINE=InnoDB;

CREATE TABLE vehicles (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_id     INT UNSIGNED NOT NULL,
  plate        VARCHAR(20) NOT NULL,
  plate_norm   VARCHAR(20) NOT NULL,                     -- upper-case, no spaces/hyphens
  kind         ENUM('hatch','suv','scooter','bike') NOT NULL,
  vehicle_type ENUM('Two-Wheeler','Four-Wheeler') NOT NULL,
  color        VARCHAR(7) NOT NULL DEFAULT '#e63946',
  photo        MEDIUMTEXT NULL,                          -- resized JPEG data-URL (optional)
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  active_plate VARCHAR(20) GENERATED ALWAYS AS (IF(is_active = 1, plate_norm, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_vehicle_active_plate (active_plate),     -- one live vehicle per plate
  KEY ix_vehicles_owner (owner_id),
  CONSTRAINT fk_vehicles_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE parking_zones (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         CHAR(1) NOT NULL,
  vehicle_type ENUM('Two-Wheeler','Four-Wheeler') NOT NULL,
  hourly_rate  DECIMAL(8,2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_zone_code (code),
  CONSTRAINT ck_zone_rate CHECK (hourly_rate > 0)
) ENGINE=InnoDB;

CREATE TABLE parking_spaces (
  id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  zone_id   INT UNSIGNED NOT NULL,
  number    SMALLINT UNSIGNED NOT NULL,
  status    ENUM('available','occupied','reserved','maintenance') NOT NULL DEFAULT 'available',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_space_zone_number (zone_id, number),
  KEY ix_space_status (status, is_active),
  CONSTRAINT fk_space_zone FOREIGN KEY (zone_id) REFERENCES parking_zones(id) ON DELETE RESTRICT,
  CONSTRAINT ck_space_number CHECK (number > 0)
) ENGINE=InnoDB;

-- Generated "open_*" columns are NULL once a row is closed, so the UNIQUE keys only constrain OPEN rows.
CREATE TABLE reservations (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         INT UNSIGNED NOT NULL,
  vehicle_id      INT UNSIGNED NOT NULL,
  space_id        INT UNSIGNED NOT NULL,
  status          ENUM('active','cancelled','converted','expired') NOT NULL DEFAULT 'active',
  reserved_at     DATETIME(3) NOT NULL,
  closed_at       DATETIME(3) NULL,
  open_space_id   INT UNSIGNED GENERATED ALWAYS AS (IF(status='active', space_id,   NULL)) STORED,
  open_vehicle_id INT UNSIGNED GENERATED ALWAYS AS (IF(status='active', vehicle_id, NULL)) STORED,
  open_user_id    INT UNSIGNED GENERATED ALWAYS AS (IF(status='active', user_id,    NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_res_open_space   (open_space_id),        -- no double booking
  UNIQUE KEY uq_res_open_vehicle (open_vehicle_id),
  UNIQUE KEY uq_res_open_user    (open_user_id),         -- one active reservation per user
  KEY ix_res_user (user_id, reserved_at),
  KEY ix_res_vehicle (vehicle_id),
  CONSTRAINT fk_res_user    FOREIGN KEY (user_id)    REFERENCES users(id),
  CONSTRAINT fk_res_vehicle FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
  CONSTRAINT fk_res_space   FOREIGN KEY (space_id)   REFERENCES parking_spaces(id)
) ENGINE=InnoDB;

CREATE TABLE parking_sessions (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  vehicle_id        INT UNSIGNED NOT NULL,
  space_id          INT UNSIGNED NOT NULL,
  reservation_id    INT UNSIGNED NULL,
  entry_time        DATETIME(3) NOT NULL,
  exit_time         DATETIME(3) NULL,
  duration_minutes  INT UNSIGNED NULL,
  fee               DECIMAL(10,2) NOT NULL DEFAULT 0,
  status            ENUM('active','completed') NOT NULL DEFAULT 'active',
  active_space_id   INT UNSIGNED GENERATED ALWAYS AS (IF(status='active', space_id,   NULL)) STORED,
  active_vehicle_id INT UNSIGNED GENERATED ALWAYS AS (IF(status='active', vehicle_id, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sess_active_space   (active_space_id),   -- one vehicle per slot
  UNIQUE KEY uq_sess_active_vehicle (active_vehicle_id), -- no duplicate active sessions
  KEY ix_sess_entry (entry_time),
  KEY ix_sess_exit (exit_time),
  KEY ix_sess_vehicle (vehicle_id),
  CONSTRAINT fk_sess_vehicle FOREIGN KEY (vehicle_id)     REFERENCES vehicles(id),
  CONSTRAINT fk_sess_space   FOREIGN KEY (space_id)       REFERENCES parking_spaces(id),
  CONSTRAINT fk_sess_res     FOREIGN KEY (reservation_id) REFERENCES reservations(id),
  CONSTRAINT ck_sess_fee CHECK (fee >= 0)
) ENGINE=InnoDB;

CREATE TABLE payments (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id INT UNSIGNED NOT NULL,
  amount     DECIMAL(10,2) NOT NULL,
  method     ENUM('cash','card','upi','wallet') NOT NULL DEFAULT 'cash',
  status     ENUM('paid','refunded') NOT NULL DEFAULT 'paid',
  paid_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pay_session (session_id),                -- a session is paid once
  KEY ix_pay_paid_at (paid_at),
  CONSTRAINT fk_pay_session FOREIGN KEY (session_id) REFERENCES parking_sessions(id),
  CONSTRAINT ck_pay_amount CHECK (amount >= 0)
) ENGINE=InnoDB;

-- Online DEMO payment attempts (same definition as database/migrations/001_demo_payments.sql).
CREATE TABLE payment_transactions (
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
