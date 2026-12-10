# The Cuteticle Co. — Studio Web Application & Booking Platform

Full-stack beauty studio website, real-time online appointment booking platform, automated communications engine, and 10-module administrative dashboard built for **The Cuteticle Co.** (founded by Diana Singh).

## Architecture Overview
- **Frontend**: React 19, Vite, Tailwind CSS, Framer Motion, TanStack Query (`artifacts/cuteticle-co`)
- **Backend API**: Express 5, TypeScript, Zod validation, structured Pino logging, persistent notification worker (`artifacts/api-server`)
- **Database**: PostgreSQL with Drizzle ORM (`lib/db`) + `btree_gist` exclusion constraint (`booking_requests_no_overlap`) for database-enforced double-booking prevention
- **Authentication**: Clerk Auth + one-time administrator claim (`admin_users`)
- **Media Storage**: Persistent Replit App Storage (Object Storage) with image MIME & 10 MB upload validation

---

## 1. How to Deploy the Application
1. Confirm all required secrets are configured in Replit **Secrets** (see Environment Variables below).
2. Run a full typecheck and automated test verification before publishing:
   ```bash
   pnpm run typecheck
   pnpm --filter @workspace/api-server run test:prod
   ```
3. Click **Publish / Deploy** in the Replit workspace. Replit builds the production assets, provisions the production PostgreSQL database, and exposes your live HTTPS domain.
4. After deployment, verify `/api/healthz` returns `{"status":"ok","database":"connected"}`.

---

## 2. How to Configure the Database
- `DATABASE_URL` is automatically provided by Replit PostgreSQL in both development and production.
- To push schema updates in development:
  ```bash
  pnpm --filter @workspace/db run push
  ```
- Core tables include: `studio_settings`, `admin_users`, `service_categories`, `studio_services`, `staff_members`, `blocked_times`, `booking_requests`, `clients`, `contact_inquiries`, `gallery_items`, `client_reviews`, `instagram_posts`, `studio_faqs`, `notification_templates`, `notification_jobs`, `promotions`, `newsletter_subscribers`, and `audit_logs`.
- On startup, the API server safely seeds only structural defaults (studio name, founder name, five service categories, unpublished FAQ topic templates, and customizable email templates) — never fabricated prices, contact details, business hours, or reviews.

---

## 3. How to Create the First Administrator
There is **no public administrator registration**.
1. Navigate to `/admin` on your live site and click **Sign in**.
2. Sign in (or create your personal account via Clerk).
3. On first visit when no administrator exists yet, the page presents a one-time **Claim Studio Admin Access** screen.
4. Click **Claim Studio Admin Access**. Your Clerk user ID is permanently recorded in `admin_users`, and the claim screen is locked for all other users.

---

## 4. How to Configure Email Delivery
Automated client notifications (request received, confirmed, declined, rescheduled, cancelled, 24-hour reminder, post-appointment thank-you) and administrator alerts use **Resend**.
1. Create a Resend account and verify your sending domain (e.g., `thecuteticleco.com`).
2. Add two secrets in Replit **Secrets**:
   - `RESEND_API_KEY` — your Resend API key
   - `BOOKING_FROM_EMAIL` — verified sender address (e.g., `The Cuteticle Co. <bookings@thecuteticleco.com>`)
3. In `/admin` → **Communications**, enter your **Administrator alert email**, customize any email template or reminder timing (default: 24 hours before), and monitor delivery status or retry any failed emails in **Delivery Log & Failures**.

---

## 5. How to Configure Business Details
1. Open `/admin` → **Business Settings**.
2. Upload your brand logo, enter your verified email, phone number, WhatsApp number, studio address, optional Google Maps embed URL, and booking/privacy policies.
3. Open `/admin` → **Website Content** to customize homepage headlines, hero photography, Diana's founder portrait and biography, gallery photos, verified client testimonials, FAQs, and Instagram links.

---

## 6. How to Add Services & Pricing
1. Open `/admin` → **Services & Pricing**.
2. Manage your five core categories (Nail Care & Enhancements, Full-Body Waxing, Makeup, Lash Services, Brow Services) or add new ones.
3. Click **Add Service** to configure service name, description, duration (minutes), TTD price (`Fixed`, `Starting From`, or `Price on Request`), optional add-ons, preparation/aftercare notes, service image, and online booking toggle.

---

## 7. How to Manage Appointment Availability
1. Open `/admin` → **Availability**.
2. Set your weekly working hours and toggle any closed days.
3. Add recurring **Lunch & Daily Breaks**.
4. Configure **Appointment Buffer** (default 15 min), **Slot Interval** (default 30 min), **Minimum Booking Notice** (default 24 hours), and **Maximum Advance Booking** (default 60 days).
5. Use **Blocked Dates & Holidays** to block full days (vacations, public holidays) or partial hours.

---

## 8. How to Back Up and Restore Business Data
- **Automatic Checkpoints**: Replit automatically snapshots your codebase and PostgreSQL database at each milestone.
- **CSV Appointment Export**: Open `/admin` → **Reports**, choose your date range, and click **Export CSV** to download an offline spreadsheet copy of appointments and recorded revenue.
- **Manual PostgreSQL Backup (`pg_dump`)**:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file=cuteticle_backup_$(date +%Y%m%d).dump
  ```
- **Manual PostgreSQL Restore (`pg_restore`)**:
  ```bash
  pg_restore --clean --if-exists --dbname="$DATABASE_URL" cuteticle_backup_YYYYMMDD.dump
  ```
- **Media Assets**: Uploaded logos, portraits, service photos, and gallery images live in persistent Replit App Storage (`DEFAULT_OBJECT_STORAGE_BUCKET_ID`) and survive deployments and restarts.

---

## Environment Variables Reference
| Variable | Purpose | Required |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | Yes |
| `CLERK_PUBLISHABLE_KEY` / `VITE_CLERK_PUBLISHABLE_KEY` | Clerk authentication public key | Yes |
| `CLERK_SECRET_KEY` | Clerk server verification key | Yes |
| `DEFAULT_OBJECT_STORAGE_BUCKET_ID` | Persistent media storage bucket | Yes |
| `RESEND_API_KEY` | Resend transactional email API key | For live emails |
| `BOOKING_FROM_EMAIL` | Verified sender email address | For live emails |
| `PAYWISE_ENV` | `sandbox` (testing) or `production` (live cards) | For PayWise card checkout |
| `PAYWISE_API_BASE_URL` | `https://sandbox-api.paywise.co` or `https://api.paywise.co` | Optional (auto-selected from `PAYWISE_ENV`) |
| `PAYWISE_SUBSCRIPTION_KEY` | PayWise `PW-subscription-key` header (`pwsk_sbx_...` / `pwsk_prod_...`) | For PayWise card checkout |
| `PAYWISE_API_KEY` | PayWise merchant `api_key` | For PayWise card checkout |
| `PAYWISE_MERCHANT_MOBILE` | Verified PayWise payee mobile number (`+1868...`) | For PayWise card checkout |
| `PAYWISE_API_VERSION` | API contract version (default `2024-10-01`) | Optional |
| `PAYWISE_IP_ADDRESS` | Fixed institution IP for PayWise network validation | Optional |
| `APP_BASE_URL` | Public HTTPS site URL for PayWise return, notify & callback URLs | Recommended for production |

---

## 9. PayWise Card Checkout Setup & Go-Live Checklist
The Cuteticle Co. enforces **NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT** using the official PayWise `2024-10-01` API (`POST /payments/request` and `GET /payments/status`).

1. **Sandbox Testing**:
   - Create a sandbox developer project at `https://sandbox-dashboard.paywise.co`.
   - Set `PAYWISE_ENV=sandbox`, `PAYWISE_SUBSCRIPTION_KEY`, `PAYWISE_API_KEY`, `PAYWISE_MERCHANT_MOBILE`, and `APP_BASE_URL` in Replit **Secrets**.
   - Complete a test card booking at `/book`, verify the redirect to `/book/payment-result`, confirm the appointment updates automatically to `Confirmed`, and verify the transaction appears under `/admin` → **Payments**.
2. **Production Activation**:
   - Obtain approved production keys from `https://dashboard.paywise.co` (`pwsk_prod_...` + live merchant `api_key`).
   - Switch `PAYWISE_ENV=production` and `PAYWISE_API_BASE_URL=https://api.paywise.co`, ensuring `APP_BASE_URL` uses your live HTTPS domain.
   - Run a small live card test and verify `GET /payments/status` reconciliation in `/admin` → **Payments**.
3. **Run Automated Verification Suites**:
   ```bash
   pnpm --filter @workspace/api-server run test:prod
   pnpm --filter @workspace/api-server run test:paywise
   ```
