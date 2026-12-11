#!/usr/bin/env node
/**
 * PostgreSQL -> MySQL 8 Data Migration Utility for The Cuteticle Co.
 *
 * Exports all existing studio data (settings, staff, categories, services, clients,
 * historical bookings with immutable prices & payment references, payment attempts,
 * events, refunds, gallery, reviews, FAQs, promotions, inquiries, newsletter,
 * notification templates/jobs, audit logs, and admin identity mappings WITHOUT
 * Clerk passwords) into a transaction-safe MySQL 8 SQL file.
 *
 * Usage:
 *   DATABASE_URL=postgres://... node cpanel/database/pg-to-mysql-migrate.mjs > cuteticle-data-export.sql
 */

import pg from "pg";

const { Client } = pg;

function mysqlEscape(val) {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "boolean") return val ? "1" : "0";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "NULL";
  if (val instanceof Date) {
    return `'${val.toISOString().replace("T", " ").replace("Z", "")}'`;
  }
  if (typeof val === "object") {
    return mysqlEscape(JSON.stringify(val));
  }
  return (
    "'" +
    String(val)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\0/g, "\\0")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r") +
    "'"
  );
}

const TABLES = [
  "studio_settings",
  "staff_members",
  "service_categories",
  "studio_services",
  "blocked_times",
  "clients",
  "booking_requests",
  "payment_attempts",
  "payment_events",
  "refund_records",
  "notification_templates",
  "notification_jobs",
  "gallery_items",
  "client_reviews",
  "studio_faqs",
  "promotions",
  "instagram_posts",
  "contact_inquiries",
  "newsletter_subscribers",
  "audit_logs",
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DATABASE_URL is required.");
    process.exit(1);
  }

  const client = new Client({ connectionString: url });
  await client.connect();

  console.log("-- The Cuteticle Co. PostgreSQL -> MySQL 8 Data Export");
  console.log(`-- Generated at ${new Date().toISOString()} UTC`);
  console.log("SET NAMES utf8mb4;");
  console.log("SET time_zone = '+00:00';");
  console.log("SET FOREIGN_KEY_CHECKS = 0;");
  console.log("START TRANSACTION;\n");

  for (const table of TABLES) {
    const res = await client.query(`SELECT * FROM ${table} ORDER BY id ASC`);
    if (res.rows.length === 0) continue;

    console.log(`-- Table: ${table} (${res.rows.length} rows)`);
    const cols = Object.keys(res.rows[0]);
    const colList = cols.map((c) => `\`${c}\``).join(", ");
    const updates = cols
      .filter((c) => c !== "id")
      .map((c) => `\`${c}\` = VALUES(\`${c}\`)`)
      .join(", ");

    for (const row of res.rows) {
      const vals = cols.map((c) => mysqlEscape(row[c])).join(", ");
      console.log(
        `INSERT INTO \`${table}\` (${colList}) VALUES (${vals}) ON DUPLICATE KEY UPDATE ${updates};`,
      );
    }
    console.log("");
  }

  // Preserve admin identity mappings without migrating Clerk passwords
  const admins = await client.query(`SELECT id, clerk_user_id, email, role, created_at FROM admin_users ORDER BY id ASC`);
  if (admins.rows.length > 0) {
    console.log("-- Admin identity mappings (password_hash intentionally NULL; set via bin/setup-admin.php)");
    for (const a of admins.rows) {
      const email = a.email || `admin-${a.id}@thecuteticleco.local`;
      console.log(
        `INSERT INTO \`admin_users\` (\`email\`, \`legacy_clerk_user_id\`, \`role\`, \`password_hash\`, \`created_at\`) VALUES (${mysqlEscape(email)}, ${mysqlEscape(a.clerk_user_id)}, ${mysqlEscape(a.role)}, NULL, ${mysqlEscape(a.created_at)}) ON DUPLICATE KEY UPDATE \`legacy_clerk_user_id\` = VALUES(\`legacy_clerk_user_id\`);`,
      );
    }
    console.log("");
  }

  // Ensure every staff member has a scheduling lock row
  console.log("INSERT IGNORE INTO staff_scheduling_locks (staff_id) SELECT id FROM staff_members;");
  console.log("INSERT IGNORE INTO staff_scheduling_locks (staff_id) VALUES (0);");
  console.log("\nCOMMIT;");
  console.log("SET FOREIGN_KEY_CHECKS = 1;");

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
