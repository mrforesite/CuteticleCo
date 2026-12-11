# The Cuteticle Co. — Express to PHP 8.2 API Compatibility Matrix

Every existing Express `/api/*` endpoint is preserved with matching HTTP methods, request schemas, and JSON response shapes under the cPanel PHP 8.2 backend (`public/api.php` → `app/src/Routes/Router.php`).

| Domain | Express Endpoint | PHP 8.2 Handler | Auth | Notes |
|---|---|---|---|---|
| Health | `GET /api/healthz` | `HealthRoutes::healthz` | Public | Verifies MySQL 8 PDO connectivity |
| SEO | `GET /api/sitemap.xml` | `HealthRoutes::sitemap` | Public | Dynamic XML sitemap for `APP_BASE_URL` |
| Auth | `GET /api/auth/me` | `AuthRoutes::me` | Public/Session | Returns `{ isAuthenticated, isAdmin, email, role, totpEnabled, csrfToken }` |
| Auth | `POST /api/auth/login` | `AuthRoutes::login` | Public (Rate-limited) | `password_verify` + optional TOTP 2FA + session regeneration |
| Auth | `POST /api/auth/logout` | `AuthRoutes::logout` | Session + CSRF | Destroys session & clears cookie |
| Auth | `POST /api/auth/password-reset/request` | `AuthRoutes::requestReset` | Public (Rate-limited) | Single-use hashed token via Resend |
| Auth | `POST /api/auth/password-reset/confirm` | `AuthRoutes::confirmReset` | Public | Resets password with strong hash |
| Auth | `POST /api/auth/2fa/setup` & `enable` & `disable` | `AuthRoutes::totp*` | Admin + CSRF | Optional RFC 6238 TOTP 2FA |
| Settings | `GET /api/studio-settings` | `StudioRoutes::get` | Public | Returns full studio settings JSON |
| Settings | `PATCH /api/studio-settings` | `StudioRoutes::update` | Admin + CSRF | Updates settings + audit log |
| Categories | `GET /api/service-categories` | `ServiceRoutes::listCategories` | Public | Ordered active/all categories |
| Categories | `POST/PATCH/DELETE /api/service-categories(/:id)` | `ServiceRoutes::*Category` | Admin + CSRF | Full category management |
| Services | `GET /api/services`, `GET /api/services/:id` | `ServiceRoutes::list/get` | Public | Supports `category`, `featured`, `activeOnly`, `bookableOnly` |
| Services | `POST/PATCH/DELETE /api/services(/:id)`, `POST /api/services/reorder` | `ServiceRoutes::*` | Admin + CSRF | Syncs JSON + `service_addons` |
| Staff | `GET /api/staff` | `BookingRoutes::listStaff` | Public | Active staff members |
| Availability | `GET /api/blocked-times`, `POST/DELETE /api/blocked-times(/:id)` | `BookingRoutes::*Blocked` | Public GET / Admin write | Full-day or partial blocks |
| Availability | `GET /api/bookings/availability` | `BookingRoutes::availability` | Public | `America/Port_of_Spain` slots blocking confirmed, active reservations, breaks, buffers |
| Self-Service | `GET /api/bookings/manage/:token` | `BookingRoutes::getManaged` | Token | Customer appointment view + policy checks |
| Self-Service | `GET /api/bookings/manage/:token/calendar.ics` | `BookingRoutes::calendarIcs` | Token | RFC 5545 `.ics` download |
| Self-Service | `POST /api/bookings/manage/:token/cancel` | `BookingRoutes::cancelManaged` | Token | Locked transaction + email notifications |
| Self-Service | `POST /api/bookings/manage/:token/reschedule` | `BookingRoutes::rescheduleManaged` | Token | `SELECT FOR UPDATE` lock + preserves verified payment |
| PayWise | `GET /api/payments/config` | `PaymentRoutes::config` | Public | Safe status (`configured`, `environment`, `reservationHoldMinutes`) |
| PayWise | `POST /api/bookings/reserve` | `PaymentRoutes::reserve` | Public (Rate-limited) | `SELECT FOR UPDATE` 15-min hold + `POST /payments/request?version=2024-10-01` |
| PayWise | `GET /api/bookings/payment-status/:token` | `PaymentRoutes::status` | Token | Authoritative server-side `GET /payments/status` check |
| PayWise | `POST /api/bookings/manage/:token/retry-payment` | `PaymentRoutes::retry` | Token | Reconciles first; single active payable attempt |
| PayWise | `GET /api/bookings/receipt/:token` | `PaymentRoutes::receipt` | Token | Branded HTML receipt for verified paid bookings only |
| PayWise | `POST /api/payments/paywise/callback` & `notify` | `PaymentRoutes::inbound` | Public | Logs sanitized event + server-side `GET /payments/status` |
| Admin Pay | `GET /api/admin/payments`, `POST /api/admin/payments/:id/reconcile`, `POST /api/admin/payments/reconcile-all`, `POST /api/admin/payments/:id/refunds`, `GET /api/admin/payments/export.csv` | `PaymentRoutes::admin*` | Admin + CSRF | Live PayWise reconciliation, refund tracking, CSV |
| Bookings | `GET /api/bookings`, `POST /api/admin/bookings`, `PATCH/DELETE /api/bookings/:id` | `BookingRoutes::admin*` | Admin + CSRF | Enforces **NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT** (HTTP 403) |
| Clients | `GET/POST /api/admin/clients`, `GET/PATCH/DELETE /api/admin/clients/:id` | `ClientRoutes::*` | Admin + CSRF | Client CRM + appointment history |
| Content | `GET/POST/PATCH/DELETE /api/gallery`, `/api/reviews`, `/api/faqs`, `/api/promotions`, `/api/instagram-posts`, `/api/inquiries` | `ContentRoutes::*` | Public GET / Admin write | Public contact form + honeypot + rate limit |
| Newsletter | `POST /api/newsletter/subscribe`, `POST /api/newsletter/unsubscribe`, `GET/DELETE /api/admin/newsletter/subscribers` | `ContentRoutes::newsletter*` | Public / Admin | Consent-gated opt-in + token unsubscribe |
| Notifications | `GET /api/admin/notifications/status`, `GET/PATCH /api/admin/notifications/templates`, `GET /api/admin/notifications/logs`, `POST /api/admin/notifications/test`, `POST /api/admin/notifications/process-due` | `NotificationRoutes::*` | Admin + CSRF | Resend status, templates, delivery logs |
| Admin Reports | `GET /api/admin/summary`, `GET /api/admin/reports`, `GET /api/admin/reports/export.csv`, `GET /api/admin/audit-logs` | `AdminRoutes::*` | Admin | Metrics, verified revenue, CSV export, audit log |
| Storage | `POST /api/storage/upload`, `GET /api/storage/objects/*` | `StorageRoutes::*` | Admin upload / Public image serve | Private local dir outside `public_html`, MIME & size checks, no executables |
