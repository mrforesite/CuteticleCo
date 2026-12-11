-- The Cuteticle Co. — MySQL 8.0+ Production Schema (InnoDB, utf8mb4, UTC timestamps)
-- Version: 001_initial_schema.sql
-- Notes:
--   - All DATETIME(3) columns store UTC timestamps.
--   - Business-facing date/time calculations use America/Port_of_Spain in PHP.
--   - Financial values use integer minor units (cents) and DECIMAL(10,2).
--   - Double-booking prevention uses InnoDB transactions + SELECT ... FOR UPDATE on staff_scheduling_locks.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(120) NOT NULL PRIMARY KEY,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS studio_settings (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  studio_name VARCHAR(255) NOT NULL DEFAULT 'The Cuteticle Co.',
  founder_name VARCHAR(255) NOT NULL DEFAULT 'Diana Singh',
  founder_bio TEXT NULL,
  founder_photo_path VARCHAR(512) NULL,
  hero_headline VARCHAR(255) NULL,
  hero_subheadline TEXT NULL,
  hero_image_url VARCHAR(512) NULL,
  announcement_enabled TINYINT(1) NOT NULL DEFAULT 0,
  announcement_text TEXT NULL,
  announcement_link VARCHAR(512) NULL,
  tagline VARCHAR(255) NULL,
  about_summary TEXT NULL,
  logo_object_path VARCHAR(512) NULL,
  instagram_url VARCHAR(512) NOT NULL DEFAULT 'https://www.instagram.com/thecuteticleco/',
  contact_email VARCHAR(255) NULL,
  contact_phone VARCHAR(64) NULL,
  whatsapp_number VARCHAR(64) NULL,
  address TEXT NULL,
  google_maps_embed_url TEXT NULL,
  booking_policy_note TEXT NULL,
  privacy_policy_note TEXT NULL,
  default_currency VARCHAR(8) NOT NULL DEFAULT 'TTD',
  timezone VARCHAR(64) NOT NULL DEFAULT 'America/Port_of_Spain',
  online_bookings_enabled TINYINT(1) NOT NULL DEFAULT 1,
  auto_confirm_bookings TINYINT(1) NOT NULL DEFAULT 0,
  allow_cancellation_requests TINYINT(1) NOT NULL DEFAULT 1,
  allow_reschedule_requests TINYINT(1) NOT NULL DEFAULT 1,
  email_reminders_enabled TINYINT(1) NOT NULL DEFAULT 1,
  reminder_hours_before INT NOT NULL DEFAULT 24,
  thank_you_hours_after INT NOT NULL DEFAULT 2,
  admin_notification_email VARCHAR(255) NULL,
  newsletter_enabled TINYINT(1) NOT NULL DEFAULT 0,
  whatsapp_default_message TEXT NULL,
  deposit_required TINYINT(1) NOT NULL DEFAULT 0,
  deposit_percentage INT NULL,
  deposit_fixed_amount DECIMAL(10,2) NULL,
  deposit_instructions TEXT NULL,
  buffer_minutes INT NOT NULL DEFAULT 15,
  slot_interval_minutes INT NOT NULL DEFAULT 30,
  reservation_hold_minutes INT NOT NULL DEFAULT 15,
  min_booking_notice_hours INT NOT NULL DEFAULT 24,
  cancellation_window_hours INT NOT NULL DEFAULT 24,
  max_advance_booking_days INT NOT NULL DEFAULT 60,
  payment_gateway_provider VARCHAR(64) NULL DEFAULT 'paywise',
  online_payments_enabled TINYINT(1) NOT NULL DEFAULT 0,
  business_hours JSON NOT NULL,
  daily_breaks JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  display_name VARCHAR(160) NULL,
  password_hash VARCHAR(255) NULL,
  legacy_clerk_user_id VARCHAR(191) NULL UNIQUE,
  role VARCHAR(32) NOT NULL DEFAULT 'admin',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  totp_secret VARCHAR(128) NULL,
  totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_password_resets (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  admin_user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_admin_pw_reset_user FOREIGN KEY (admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE,
  INDEX idx_admin_pw_reset_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff_members (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  title VARCHAR(160) NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Dedicated row-level mutex table for concurrency-safe MySQL 8 double-booking prevention.
-- Every availability check + reservation/confirmation/reschedule/cancellation acquires
-- SELECT staff_id FROM staff_scheduling_locks WHERE staff_id = ? FOR UPDATE inside an InnoDB transaction.
CREATE TABLE IF NOT EXISTS staff_scheduling_locks (
  staff_id INT UNSIGNED NOT NULL PRIMARY KEY,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_categories (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(160) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  image_url VARCHAR(512) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS studio_services (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  category_id INT UNSIGNED NULL,
  category VARCHAR(160) NOT NULL,
  name VARCHAR(255) NOT NULL,
  short_description TEXT NOT NULL,
  description TEXT NOT NULL,
  detailed_description TEXT NULL,
  featured_image_url VARCHAR(512) NULL,
  pricing_type VARCHAR(32) NOT NULL DEFAULT 'on_request',
  price_amount DECIMAL(10,2) NULL,
  currency VARCHAR(8) NULL DEFAULT 'TTD',
  price_label VARCHAR(120) NULL,
  duration_minutes INT NULL,
  preparation_instructions TEXT NULL,
  aftercare_instructions TEXT NULL,
  addons JSON NOT NULL,
  booking_mode VARCHAR(32) NOT NULL DEFAULT 'informational',
  booking_availability_note TEXT NULL,
  is_bookable TINYINT(1) NOT NULL DEFAULT 0,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_service_category FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE SET NULL,
  INDEX idx_services_cat_active (category_id, is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_addons (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  service_id INT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  price_cents INT NOT NULL DEFAULT 0,
  duration_minutes INT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_service_addon_service FOREIGN KEY (service_id) REFERENCES studio_services(id) ON DELETE CASCADE,
  INDEX idx_service_addons_service (service_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blocked_times (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  staff_id INT UNSIGNED NULL,
  date CHAR(10) NOT NULL,
  start_time VARCHAR(5) NULL,
  end_time VARCHAR(5) NULL,
  reason VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_blocked_staff FOREIGN KEY (staff_id) REFERENCES staff_members(id) ON DELETE CASCADE,
  INDEX idx_blocked_date_staff (date, staff_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(64) NULL,
  preferred_contact_method VARCHAR(32) NOT NULL DEFAULT 'email',
  email_opt_in TINYINT(1) NOT NULL DEFAULT 1,
  whatsapp_opt_in TINYINT(1) NOT NULL DEFAULT 0,
  sms_opt_in TINYINT(1) NOT NULL DEFAULT 0,
  private_notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS booking_requests (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  booking_reference VARCHAR(64) NULL UNIQUE,
  management_token VARCHAR(96) NULL UNIQUE,
  client_id INT UNSIGNED NULL,
  staff_id INT UNSIGNED NULL,
  client_name VARCHAR(255) NOT NULL,
  first_name VARCHAR(120) NULL,
  last_name VARCHAR(120) NULL,
  client_email VARCHAR(255) NOT NULL,
  client_phone VARCHAR(64) NULL,
  service_id INT UNSIGNED NULL,
  service_category VARCHAR(160) NOT NULL,
  service_name VARCHAR(255) NOT NULL,
  selected_addons JSON NOT NULL,
  service_snapshot JSON NULL,
  preferred_date CHAR(10) NOT NULL,
  preferred_time_window VARCHAR(64) NOT NULL,
  start_time VARCHAR(5) NULL,
  end_time VARCHAR(5) NULL,
  start_at DATETIME(3) NULL,
  end_at DATETIME(3) NULL,
  reservation_expires_at DATETIME(3) NULL,
  duration_minutes INT NULL,
  buffer_minutes INT NOT NULL DEFAULT 0,
  total_price_amount DECIMAL(10,2) NULL,
  required_amount_cents INT NOT NULL DEFAULT 0,
  amount_paid_cents INT NOT NULL DEFAULT 0,
  currency VARCHAR(8) NOT NULL DEFAULT 'TTD',
  price_label VARCHAR(120) NULL,
  deposit_required TINYINT(1) NOT NULL DEFAULT 0,
  deposit_amount DECIMAL(10,2) NULL,
  policy_accepted TINYINT(1) NOT NULL DEFAULT 0,
  policy_accepted_at DATETIME(3) NULL,
  payment_status VARCHAR(32) NOT NULL DEFAULT 'not_initiated',
  amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(64) NULL,
  receipt_number VARCHAR(64) NULL UNIQUE,
  paid_at DATETIME(3) NULL,
  reschedule_requested_date CHAR(10) NULL,
  reschedule_requested_time VARCHAR(5) NULL,
  reschedule_reason TEXT NULL,
  cancellation_reason TEXT NULL,
  notes TEXT NULL,
  status VARCHAR(48) NOT NULL DEFAULT 'awaiting_payment',
  admin_notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_booking_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
  CONSTRAINT fk_booking_staff FOREIGN KEY (staff_id) REFERENCES staff_members(id) ON DELETE SET NULL,
  CONSTRAINT fk_booking_service FOREIGN KEY (service_id) REFERENCES studio_services(id) ON DELETE SET NULL,
  INDEX idx_booking_staff_range (staff_id, status, start_at, end_at),
  INDEX idx_booking_date (preferred_date, status),
  INDEX idx_booking_res_expires (status, reservation_expires_at),
  INDEX idx_booking_client (client_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_attempts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  booking_id INT UNSIGNED NOT NULL,
  provider VARCHAR(32) NOT NULL DEFAULT 'paywise',
  merchant_transaction_ref VARCHAR(120) NOT NULL UNIQUE,
  paywise_payment_id VARCHAR(191) NULL UNIQUE,
  checkout_url TEXT NULL,
  amount_cents INT NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'TTD',
  payment_channel VARCHAR(32) NOT NULL DEFAULT 'payment_link',
  payment_method VARCHAR(32) NOT NULL DEFAULT 'card',
  status VARCHAR(32) NOT NULL DEFAULT 'not_initiated',
  expires_at DATETIME(3) NULL,
  verified_at DATETIME(3) NULL,
  last_reconciled_at DATETIME(3) NULL,
  failure_reason TEXT NULL,
  last_verified_payload JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_payment_attempt_booking FOREIGN KEY (booking_id) REFERENCES booking_requests(id) ON DELETE CASCADE,
  INDEX idx_payment_attempt_booking_status (booking_id, status),
  INDEX idx_payment_attempt_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_events (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  payment_attempt_id INT UNSIGNED NULL,
  booking_id INT UNSIGNED NULL,
  source VARCHAR(32) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  external_status VARCHAR(64) NULL,
  sanitized_payload JSON NOT NULL,
  received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_payment_event_attempt FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE SET NULL,
  CONSTRAINT fk_payment_event_booking FOREIGN KEY (booking_id) REFERENCES booking_requests(id) ON DELETE SET NULL,
  INDEX idx_payment_events_attempt (payment_attempt_id, received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refund_records (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  booking_id INT UNSIGNED NOT NULL,
  payment_attempt_id INT UNSIGNED NOT NULL,
  amount_cents INT NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'TTD',
  status VARCHAR(32) NOT NULL DEFAULT 'refund_pending',
  reason TEXT NOT NULL,
  external_refund_ref VARCHAR(160) NULL,
  notes TEXT NULL,
  resolved_by VARCHAR(160) NULL,
  resolved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_refund_booking FOREIGN KEY (booking_id) REFERENCES booking_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_refund_attempt FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE CASCADE,
  INDEX idx_refund_attempt (payment_attempt_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_templates (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `key` VARCHAR(64) NOT NULL UNIQUE,
  audience VARCHAR(32) NOT NULL DEFAULT 'client',
  label VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  subject VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_jobs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  idempotency_key VARCHAR(191) NOT NULL UNIQUE,
  booking_id INT UNSIGNED NULL,
  template_key VARCHAR(64) NOT NULL,
  audience VARCHAR(32) NOT NULL DEFAULT 'client',
  recipient_email VARCHAR(255) NOT NULL,
  recipient_name VARCHAR(255) NULL,
  subject VARCHAR(255) NOT NULL,
  html_body MEDIUMTEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'scheduled',
  scheduled_for DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  provider_message_id VARCHAR(191) NULL,
  sent_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_notif_due (status, scheduled_for),
  INDEX idx_notif_booking (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS gallery_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  alt_text VARCHAR(255) NULL,
  category VARCHAR(160) NOT NULL,
  caption TEXT NULL,
  image_url VARCHAR(512) NOT NULL,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS client_reviews (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  client_name VARCHAR(255) NOT NULL,
  service_category VARCHAR(160) NULL,
  rating INT NOT NULL,
  quote TEXT NOT NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS studio_faqs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NULL,
  category VARCHAR(120) NOT NULL DEFAULT 'General',
  is_published TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS promotions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  category VARCHAR(120) NOT NULL DEFAULT 'Seasonal Promotion',
  description TEXT NOT NULL,
  cta_label VARCHAR(120) NULL,
  cta_link VARCHAR(512) NULL,
  starts_at VARCHAR(32) NULL,
  ends_at VARCHAR(32) NULL,
  show_as_banner TINYINT(1) NOT NULL DEFAULT 0,
  is_published TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS instagram_posts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  image_url VARCHAR(512) NOT NULL,
  caption TEXT NULL,
  post_url VARCHAR(512) NOT NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contact_inquiries (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(64) NULL,
  category VARCHAR(120) NOT NULL DEFAULT 'General Enquiry',
  subject VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'unread',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  first_name VARCHAR(120) NULL,
  marketing_consent TINYINT(1) NOT NULL DEFAULT 1,
  consent_text TEXT NOT NULL,
  consented_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  status VARCHAR(32) NOT NULL DEFAULT 'subscribed',
  unsubscribe_token VARCHAR(96) NOT NULL UNIQUE,
  unsubscribed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id VARCHAR(120) NULL,
  actor_email VARCHAR(255) NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NULL,
  summary TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key VARCHAR(191) NOT NULL PRIMARY KEY,
  hits INT UNSIGNED NOT NULL DEFAULT 1,
  window_reset_at DATETIME(3) NOT NULL,
  INDEX idx_rate_reset (window_reset_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cron_locks (
  lock_name VARCHAR(64) NOT NULL PRIMARY KEY,
  owner_token VARCHAR(64) NOT NULL,
  locked_until DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
