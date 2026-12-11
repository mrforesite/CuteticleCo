-- The Cuteticle Co. — Idempotent Default Studio Seed (002_seed_defaults.sql)

SET NAMES utf8mb4;
SET time_zone = '+00:00';

INSERT INTO studio_settings (
  id, studio_name, founder_name, tagline, about_summary, instagram_url,
  default_currency, timezone, online_bookings_enabled, auto_confirm_bookings,
  business_hours, daily_breaks
)
SELECT
  1,
  'The Cuteticle Co.',
  'Diana Singh',
  'Make a little time for you.',
  'An intimate, one-on-one luxury nail, waxing, makeup, lash, and brow studio founded by Diana Singh in Trinidad & Tobago.',
  'https://www.instagram.com/thecuteticleco/',
  'TTD',
  'America/Port_of_Spain',
  1,
  0,
  JSON_ARRAY(
    JSON_OBJECT('day','Sunday','isClosed',false,'openTime','10:00','closeTime','17:00','note',NULL),
    JSON_OBJECT('day','Monday','isClosed',false,'openTime','09:00','closeTime','20:30','note',NULL),
    JSON_OBJECT('day','Tuesday','isClosed',false,'openTime','09:00','closeTime','20:00','note',NULL),
    JSON_OBJECT('day','Wednesday','isClosed',false,'openTime','09:00','closeTime','20:30','note',NULL),
    JSON_OBJECT('day','Thursday','isClosed',false,'openTime','09:00','closeTime','20:00','note',NULL),
    JSON_OBJECT('day','Friday','isClosed',false,'openTime','09:00','closeTime','20:00','note',NULL),
    JSON_OBJECT('day','Saturday','isClosed',false,'openTime','08:00','closeTime','17:00','note',NULL)
  ),
  JSON_ARRAY()
WHERE NOT EXISTS (SELECT 1 FROM studio_settings WHERE id = 1);

INSERT INTO staff_members (id, name, title, is_default, is_active)
SELECT 1, 'Diana Singh', 'Founder & Lead Esthetician', 1, 1
WHERE NOT EXISTS (SELECT 1 FROM staff_members WHERE id = 1);

INSERT IGNORE INTO staff_scheduling_locks (staff_id) VALUES (0), (1);

INSERT IGNORE INTO service_categories (slug, name, description, sort_order, is_active) VALUES
('nail-care-enhancements', 'Nail Care & Enhancements', 'Precision manicure, pedicure, Gel-X, and Builder Gel treatments crafted with care.', 1, 1),
('full-body-waxing', 'Full-Body Waxing', 'Gentle, hygienic hard and soft waxing services for lasting smoothness.', 2, 1),
('makeup', 'Makeup', 'Flawless glam for birthdays, Carnival, bridal, and special occasions.', 3, 1),
('lash-services', 'Lash Services', 'Classic, Textured Classic, Hybrid, and Volume eyelash extensions.', 4, 1),
('brow-services', 'Brow Services', 'Precision brow mapping, waxing, and custom tinting.', 5, 1);

INSERT IGNORE INTO notification_templates (`key`, audience, label, description, enabled, subject, body) VALUES
('booking_confirmed', 'client', 'Appointment Confirmed', 'Sent automatically once a verified PayWise payment confirms the appointment.', 1,
 'Your appointment is confirmed! — {{studio_name}}',
 'Hi {{first_name}},\n\nThank you for making a little time for yourself!\n\nYour payment has been successfully received, and your appointment at {{studio_name}} is officially confirmed.\n\n{{appointment_details}}\n\nWe look forward to welcoming you and helping you look and feel your best.\n\nWith love,\n{{studio_name}}'),
('booking_reminder', 'client', 'Appointment Reminder', 'Sent automatically prior to a confirmed appointment.', 1,
 'A gentle reminder for your upcoming visit — {{studio_name}}',
 'Hi {{first_name}},\n\nWe are looking forward to welcoming you soon at {{studio_name}}.\n\n{{appointment_details}}\n\nWith love,\n{{studio_name}}'),
('booking_rescheduled', 'client', 'Appointment Rescheduled', 'Sent when an appointment date or time is updated.', 1,
 'Your appointment has been rescheduled — {{studio_name}}',
 'Hi {{first_name}},\n\nYour appointment at {{studio_name}} has been updated.\n\n{{appointment_details}}\n\nWith love,\n{{studio_name}}'),
('booking_cancelled', 'client', 'Appointment Cancelled', 'Sent when an appointment is cancelled.', 1,
 'Your appointment has been cancelled — {{studio_name}}',
 'Hi {{first_name}},\n\nYour appointment at {{studio_name}} has been cancelled as requested.\n\n{{appointment_details}}\n\nWith love,\n{{studio_name}}'),
('admin_new_booking', 'admin', 'Admin New Verified Booking', 'Sent to studio admin when a verified booking is confirmed.', 1,
 'New Confirmed Booking — {{client_name}} ({{service_name}})',
 'A new verified booking has been confirmed:\n\n{{appointment_details}}'),
('admin_cancellation_request', 'admin', 'Admin Cancellation Notice', 'Sent to studio admin when a client cancels an appointment.', 1,
 'Appointment Cancelled — {{client_name}}',
 'An appointment was cancelled:\n\n{{appointment_details}}'),
('admin_reschedule_request', 'admin', 'Admin Reschedule Notice', 'Sent to studio admin when a client reschedules an appointment.', 1,
 'Appointment Rescheduled — {{client_name}}',
 'An appointment was rescheduled:\n\n{{appointment_details}}');
