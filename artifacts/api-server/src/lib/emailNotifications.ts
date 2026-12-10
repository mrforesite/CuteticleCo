import {
  db,
  notificationJobsTable,
  notificationTemplatesTable,
  type BookingRequestRow,
  type NotificationJobRow,
  type NotificationTemplateRow,
  type StudioSettingsRow,
} from "@workspace/db";
import { and, eq, lte, sql } from "drizzle-orm";
import { formatTimeLabel } from "./bookingEngine";
import { logger } from "./logger";

export interface EmailSendResult {
  sent: boolean;
  reason?: string;
  jobId?: number;
}

export const DEFAULT_TEMPLATES: Array<{
  key: string;
  audience: "client" | "admin";
  label: string;
  description: string;
  enabled: boolean;
  subject: string;
  body: string;
}> = [
  {
    key: "booking_received",
    audience: "client",
    label: "Appointment Request Received",
    description:
      "Sent immediately when a guest submits a new booking request awaiting confirmation.",
    enabled: true,
    subject: "We received your request — {{studio_name}} ({{reference}})",
    body: `Hi {{first_name}},

Thank you for requesting an appointment with {{studio_name}}. We have received your booking details and will review your request shortly.

{{appointment_details}}

You can view or manage your request anytime using the button below.

With love,
{{studio_name}}`,
  },
  {
    key: "booking_confirmed",
    audience: "client",
    label: "Appointment Confirmed",
    description:
      "Sent automatically once a verified PayWise payment confirms the appointment.",
    enabled: true,
    subject: "Your appointment is confirmed! — {{studio_name}}",
    body: `Hi {{first_name}},

Thank you for making a little time for yourself!

Your payment has been successfully received, and your appointment at {{studio_name}} is officially confirmed.

{{appointment_details}}

We look forward to welcoming you and helping you look and feel your best.

With love,
{{studio_name}}`,
  },
  {
    key: "booking_declined",
    audience: "client",
    label: "Appointment Declined",
    description:
      "Sent when a pending booking request cannot be accommodated.",
    enabled: true,
    subject: "Update on your appointment request — {{studio_name}}",
    body: `Hi {{first_name}},

Thank you for thinking of {{studio_name}}. Unfortunately, we are unable to accommodate your requested time for {{service_name}} on {{date}} at {{time}}.

We would still love to welcome you — please visit our booking page to select another available time, or reply to this email and we will gladly help find a slot that works for you.

With love,
{{studio_name}}`,
  },
  {
    key: "booking_rescheduled",
    audience: "client",
    label: "Appointment Rescheduled",
    description: "Sent whenever an appointment date or time is updated.",
    enabled: true,
    subject: "Your appointment has been rescheduled — {{studio_name}}",
    body: `Hi {{first_name}},

Your appointment at {{studio_name}} has been updated to a new time. Here are your refreshed details:

{{appointment_details}}

We look forward to seeing you then.

With love,
{{studio_name}}`,
  },
  {
    key: "booking_cancelled",
    audience: "client",
    label: "Appointment Cancelled",
    description:
      "Sent when an appointment is cancelled by either the client or the studio.",
    enabled: true,
    subject: "Your appointment has been cancelled — {{studio_name}}",
    body: `Hi {{first_name}},

This is a confirmation that your appointment for {{service_name}} on {{date}} at {{time}} has been cancelled.

Whenever you are ready for your next moment of self-care, we would love to welcome you back.

With love,
{{studio_name}}`,
  },
  {
    key: "booking_reminder",
    audience: "client",
    label: "Appointment Reminder",
    description:
      "Scheduled reminder sent automatically before a confirmed appointment (default 24 hours prior).",
    enabled: true,
    subject: "Gentle reminder: Your appointment is coming up — {{studio_name}}",
    body: `Hi {{first_name}},

Just a gentle reminder that your upcoming appointment at {{studio_name}} is almost here.

{{appointment_details}}

If you need to adjust your booking, please use the link below as soon as possible. We can't wait to welcome you.

With love,
{{studio_name}}`,
  },
  {
    key: "post_appointment_thank_you",
    audience: "client",
    label: "Post-Appointment Thank-You",
    description:
      "Warm follow-up sent after an appointment is marked completed.",
    enabled: true,
    subject: "Thank you for visiting {{studio_name}}",
    body: `Hi {{first_name}},

Thank you so much for spending a little time with us at {{studio_name}} for your {{service_name}}. It was truly a pleasure taking care of you.

Whenever you are ready for your next refresh, we will be here waiting for you.

With love,
{{studio_name}}`,
  },
  {
    key: "admin_new_booking",
    audience: "admin",
    label: "Admin Alert: New Booking Request",
    description:
      "Notifies the studio administrator immediately when a new online booking is submitted.",
    enabled: true,
    subject: "New booking: {{client_name}} — {{service_name}} ({{date}})",
    body: `Hello Diana,

A new online appointment has been submitted on {{studio_name}}.

{{appointment_details}}

Client: {{client_name}} ({{client_email}} {{client_phone}})

Sign in to your Studio Admin dashboard to review, confirm, or manage this appointment.`,
  },
  {
    key: "admin_cancellation_request",
    audience: "admin",
    label: "Admin Alert: Cancellation Request",
    description:
      "Notifies the studio administrator when a client cancels an appointment online.",
    enabled: true,
    subject: "Appointment cancelled by client: {{client_name}} ({{date}})",
    body: `Hello Diana,

{{client_name}} has cancelled their appointment via their self-service booking link.

{{appointment_details}}

The time slot has been released back into your studio availability.`,
  },
  {
    key: "admin_reschedule_request",
    audience: "admin",
    label: "Admin Alert: Rescheduling Request",
    description:
      "Notifies the studio administrator when a client reschedules an appointment online.",
    enabled: true,
    subject: "Appointment rescheduled by client: {{client_name}} ({{date}})",
    body: `Hello Diana,

{{client_name}} has rescheduled their appointment online. Here are the updated appointment details:

{{appointment_details}}`,
  },
  {
    key: "admin_new_enquiry",
    audience: "admin",
    label: "Admin Alert: New Website Enquiry",
    description:
      "Notifies the studio administrator when someone submits the Contact page enquiry form.",
    enabled: true,
    subject: "New enquiry [{{category}}]: {{enquiry_subject}}",
    body: `Hello Diana,

You received a new website enquiry from {{client_name}} ({{client_email}}).

Category: {{category}}
Subject: {{enquiry_subject}}

Message:
{{enquiry_message}}`,
  },
];

let templatesSeeded = false;

export async function ensureDefaultNotificationTemplates(): Promise<void> {
  if (templatesSeeded) return;
  for (const tpl of DEFAULT_TEMPLATES) {
    await db
      .insert(notificationTemplatesTable)
      .values(tpl)
      .onConflictDoNothing({ target: notificationTemplatesTable.key });
  }
  templatesSeeded = true;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function interpolate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? "");
}

function buildAppointmentDetailsHtml(
  booking: BookingRequestRow,
  settings: StudioSettingsRow,
): string {
  const timeText = booking.startTime
    ? formatTimeLabel(booking.startTime)
    : booking.preferredTimeWindow;
  const rows: Array<[string, string]> = [
    ["Reference", booking.bookingReference ?? `#${booking.id}`],
    ["Service", booking.serviceName],
    ["Date", booking.preferredDate],
    ["Time", `${timeText} (${settings.timezone || "America/Port_of_Spain"})`],
  ];
  if (booking.durationMinutes) {
    rows.push(["Duration", `${booking.durationMinutes} min`]);
  }
  if (booking.priceLabel) {
    rows.push(["Price", booking.priceLabel]);
  }
  if (booking.amountPaidCents > 0) {
    rows.push([
      "Amount Paid",
      `${booking.currency || "TTD"} ${(booking.amountPaidCents / 100).toFixed(2)} (${booking.paymentMethod || "PayWise Card"})`,
    ]);
    if (booking.receiptNumber) {
      rows.push(["Receipt Number", booking.receiptNumber]);
    }
    const totalCents = booking.totalPriceAmount
      ? Math.round(booking.totalPriceAmount * 100)
      : booking.requiredAmountCents;
    const balanceCents = Math.max(0, totalCents - booking.amountPaidCents);
    if (balanceCents > 0) {
      rows.push([
        "Remaining Balance",
        `${booking.currency || "TTD"} ${(balanceCents / 100).toFixed(2)}`,
      ]);
    }
  }
  if (settings.address) {
    rows.push(["Location", settings.address]);
  }

  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FAF7F2;border:1px solid #EAD4D5;border-radius:14px;margin:22px 0;">
    <tr>
      <td style="padding:18px 20px;">
        <p style="margin:0 0 10px;font-family:sans-serif;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#C5A059;">Appointment Details</p>
        ${rows
          .map(
            ([label, val]) =>
              `<p style="margin:5px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;line-height:1.5;color:#342B29;"><strong style="color:#6E5F5B;">${escapeHtml(label)}:</strong> ${escapeHtml(val)}</p>`,
          )
          .join("")}
      </td>
    </tr>
  </table>`;
}

export function renderBrandedEmailHtml(params: {
  studioName: string;
  headline: string;
  bodyText: string;
  detailsHtml?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}): string {
  const paragraphs = params.bodyText
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      if (block === "__APPOINTMENT_DETAILS__") {
        return params.detailsHtml ?? "";
      }
      const htmlLines = escapeHtml(block).replace(/\n/g, "<br/>");
      return `<p style="margin:0 0 15px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.68;color:#4B403D;">${htmlLines}</p>`;
    })
    .join("");

  const ctaBlock =
    params.ctaLabel && params.ctaUrl
      ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:26px 0 8px;">
          <tr>
            <td align="center" style="border-radius:999px;background:#342B29;">
              <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:13px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:12px;letter-spacing:1.8px;text-transform:uppercase;color:#FAF7F2;text-decoration:none;border-radius:999px;">
                ${escapeHtml(params.ctaLabel)}
              </a>
            </td>
          </tr>
        </table>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(params.studioName)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FAF7F2;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF7F2;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border:1px solid #EAD4D5;border-radius:22px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#FAF7F2 0%,#F4E6E6 100%);padding:30px 32px 24px;border-bottom:1px solid #EAD4D5;text-align:center;">
              <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:0.5px;color:#342B29;">
                ${escapeHtml(params.studioName)}
              </p>
              <div style="width:44px;height:1px;background:#C5A059;margin:12px auto 10px;"></div>
              <p style="margin:0;font-family:sans-serif;font-size:10px;letter-spacing:2.4px;text-transform:uppercase;color:#C5A059;">
                Beauty &middot; Confidence &middot; Self-Care
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 28px;">
              <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:normal;line-height:1.25;color:#342B29;">
                ${escapeHtml(params.headline)}
              </h1>
              ${paragraphs}
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background-color:#FAF7F2;padding:20px 32px;border-top:1px solid #EAD4D5;text-align:center;">
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:12px;line-height:1.6;color:#8D7E7A;">
                ${escapeHtml(params.footerNote || `${params.studioName} — A little time for you.`)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function deliverViaResend(params: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.BOOKING_FROM_EMAIL;

  if (!apiKey || !fromEmail) {
    return {
      ok: false,
      error:
        "Email provider credentials (RESEND_API_KEY and BOOKING_FROM_EMAIL) are not configured yet.",
    };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        ...(params.replyTo ? { reply_to: params.replyTo } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        error: `Resend API error (${res.status}): ${errText.slice(0, 240) || res.statusText}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, messageId: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error sending email",
    };
  }
}

async function getTemplate(
  key: string,
): Promise<NotificationTemplateRow | null> {
  await ensureDefaultNotificationTemplates();
  const [tpl] = await db
    .select()
    .from(notificationTemplatesTable)
    .where(eq(notificationTemplatesTable.key, key))
    .limit(1);
  return tpl ?? null;
}

function buildBookingVars(
  booking: BookingRequestRow,
  settings: StudioSettingsRow,
  managementUrl?: string,
): Record<string, string> {
  const firstName = booking.clientName.trim().split(/\s+/)[0] || "there";
  const timeText = booking.startTime
    ? formatTimeLabel(booking.startTime)
    : booking.preferredTimeWindow;
  return {
    first_name: firstName,
    client_name: booking.clientName,
    client_email: booking.clientEmail,
    client_phone: booking.clientPhone ? `· ${booking.clientPhone}` : "",
    service_name: booking.serviceName,
    date: booking.preferredDate,
    time: timeText,
    reference: booking.bookingReference ?? `#${booking.id}`,
    price: booking.priceLabel ?? "Price on request",
    studio_name: settings.studioName || "The Cuteticle Co.",
    management_url: managementUrl ?? "",
    appointment_details: "__APPOINTMENT_DETAILS__",
  };
}

export async function dispatchImmediateNotification(params: {
  idempotencyKey: string;
  bookingId?: number | null;
  templateKey: string;
  recipientEmail: string;
  recipientName?: string | null;
  subject: string;
  htmlBody: string;
  audience: "client" | "admin";
  replyTo?: string;
}): Promise<EmailSendResult> {
  const [inserted] = await db
    .insert(notificationJobsTable)
    .values({
      idempotencyKey: params.idempotencyKey,
      bookingId: params.bookingId ?? null,
      templateKey: params.templateKey,
      audience: params.audience,
      recipientEmail: params.recipientEmail,
      recipientName: params.recipientName ?? null,
      subject: params.subject,
      htmlBody: params.htmlBody,
      status: "processing",
      scheduledFor: new Date(),
      attempts: 1,
    })
    .onConflictDoNothing({ target: notificationJobsTable.idempotencyKey })
    .returning();

  // Already processed or queued with this exact idempotencyKey -> prevent duplicate send
  if (!inserted) {
    return { sent: false, reason: "Duplicate notification prevented" };
  }

  const delivery = await deliverViaResend({
    to: params.recipientEmail,
    subject: params.subject,
    html: params.htmlBody,
    replyTo: params.replyTo,
  });

  if (delivery.ok) {
    await db
      .update(notificationJobsTable)
      .set({
        status: "sent",
        providerMessageId: delivery.messageId ?? null,
        sentAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(notificationJobsTable.id, inserted.id));
    return { sent: true, jobId: inserted.id };
  }

  await db
    .update(notificationJobsTable)
    .set({
      status: "failed",
      lastError: delivery.error ?? "Delivery failed",
      updatedAt: new Date(),
    })
    .where(eq(notificationJobsTable.id, inserted.id));

  logger.warn(
    { templateKey: params.templateKey, error: delivery.error },
    "Notification delivery failed",
  );
  return { sent: false, reason: delivery.error, jobId: inserted.id };
}

export async function sendBookingLifecycleEmail(params: {
  templateKey:
    | "booking_received"
    | "booking_confirmed"
    | "booking_declined"
    | "booking_rescheduled"
    | "booking_cancelled"
    | "post_appointment_thank_you";
  booking: BookingRequestRow;
  settings: StudioSettingsRow;
  managementUrl?: string;
  idempotencySuffix?: string;
}): Promise<EmailSendResult> {
  const tpl = await getTemplate(params.templateKey);
  if (!tpl || !tpl.enabled) {
    return { sent: false, reason: "Notification type disabled" };
  }

  const vars = buildBookingVars(
    params.booking,
    params.settings,
    params.managementUrl,
  );
  const subject = interpolate(tpl.subject, vars);
  const bodyText = interpolate(tpl.body, vars);
  const detailsHtml = buildAppointmentDetailsHtml(
    params.booking,
    params.settings,
  );

  const showCta =
    params.managementUrl &&
    params.templateKey !== "booking_cancelled" &&
    params.templateKey !== "booking_declined" &&
    params.templateKey !== "post_appointment_thank_you";

  const htmlBody = renderBrandedEmailHtml({
    studioName: params.settings.studioName || "The Cuteticle Co.",
    headline: tpl.label,
    bodyText,
    detailsHtml,
    ctaLabel: showCta ? "Manage Your Appointment" : undefined,
    ctaUrl: showCta ? params.managementUrl : undefined,
  });

  const suffix =
    params.idempotencySuffix ??
    `${params.booking.preferredDate}:${params.booking.startTime ?? "flex"}`;

  return dispatchImmediateNotification({
    idempotencyKey: `booking:${params.booking.id}:${params.templateKey}:${suffix}`,
    bookingId: params.booking.id,
    templateKey: params.templateKey,
    audience: "client",
    recipientEmail: params.booking.clientEmail,
    recipientName: params.booking.clientName,
    subject,
    htmlBody,
  });
}

export async function sendAdminBookingAlert(params: {
  templateKey:
    | "admin_new_booking"
    | "admin_cancellation_request"
    | "admin_reschedule_request";
  booking: BookingRequestRow;
  settings: StudioSettingsRow;
  adminUrl?: string;
  idempotencySuffix?: string;
}): Promise<EmailSendResult> {
  const toEmail =
    params.settings.adminNotificationEmail || params.settings.contactEmail;
  if (!toEmail) {
    return { sent: false, reason: "Admin notification email not configured" };
  }

  const tpl = await getTemplate(params.templateKey);
  if (!tpl || !tpl.enabled) {
    return { sent: false, reason: "Admin alert disabled" };
  }

  const vars = buildBookingVars(params.booking, params.settings);
  const subject = interpolate(tpl.subject, vars);
  const bodyText = interpolate(tpl.body, vars);
  const detailsHtml = buildAppointmentDetailsHtml(
    params.booking,
    params.settings,
  );

  const htmlBody = renderBrandedEmailHtml({
    studioName: params.settings.studioName || "The Cuteticle Co.",
    headline: tpl.label,
    bodyText,
    detailsHtml,
    ctaLabel: params.adminUrl ? "Open Studio Admin" : undefined,
    ctaUrl: params.adminUrl,
  });

  const suffix =
    params.idempotencySuffix ??
    `${params.booking.preferredDate}:${params.booking.startTime ?? "flex"}`;

  return dispatchImmediateNotification({
    idempotencyKey: `admin:${params.booking.id}:${params.templateKey}:${suffix}`,
    bookingId: params.booking.id,
    templateKey: params.templateKey,
    audience: "admin",
    recipientEmail: toEmail,
    recipientName: params.settings.founderName || "Diana Singh",
    subject,
    htmlBody,
    replyTo: params.booking.clientEmail,
  });
}

export async function cancelPendingBookingReminders(
  bookingId: number,
): Promise<void> {
  await db
    .update(notificationJobsTable)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(notificationJobsTable.bookingId, bookingId),
        eq(notificationJobsTable.templateKey, "booking_reminder"),
        eq(notificationJobsTable.status, "scheduled"),
      ),
    );
}

export async function scheduleBookingReminder(params: {
  booking: BookingRequestRow;
  settings: StudioSettingsRow;
  managementUrl?: string;
}): Promise<void> {
  if (!params.settings.emailRemindersEnabled) return;
  if (!params.booking.startAt) return;

  const tpl = await getTemplate("booking_reminder");
  if (!tpl || !tpl.enabled) return;

  const hoursBefore = Math.max(1, params.settings.reminderHoursBefore ?? 24);
  const scheduledFor = new Date(
    params.booking.startAt.getTime() - hoursBefore * 60 * 60 * 1000,
  );

  // Only schedule if the appointment itself is still in the future
  if (params.booking.startAt.getTime() <= Date.now()) return;

  await cancelPendingBookingReminders(params.booking.id);

  const vars = buildBookingVars(
    params.booking,
    params.settings,
    params.managementUrl,
  );
  const subject = interpolate(tpl.subject, vars);
  const bodyText = interpolate(tpl.body, vars);
  const detailsHtml = buildAppointmentDetailsHtml(
    params.booking,
    params.settings,
  );

  const htmlBody = renderBrandedEmailHtml({
    studioName: params.settings.studioName || "The Cuteticle Co.",
    headline: tpl.label,
    bodyText,
    detailsHtml,
    ctaLabel: params.managementUrl ? "Manage Your Appointment" : undefined,
    ctaUrl: params.managementUrl,
  });

  const effectiveSchedule =
    scheduledFor.getTime() < Date.now() ? new Date() : scheduledFor;

  await db
    .insert(notificationJobsTable)
    .values({
      idempotencyKey: `booking:${params.booking.id}:booking_reminder:${params.booking.startAt.toISOString()}`,
      bookingId: params.booking.id,
      templateKey: "booking_reminder",
      audience: "client",
      recipientEmail: params.booking.clientEmail,
      recipientName: params.booking.clientName,
      subject,
      htmlBody,
      status: "scheduled",
      scheduledFor: effectiveSchedule,
      attempts: 0,
    })
    .onConflictDoNothing({ target: notificationJobsTable.idempotencyKey });
}

export async function sendBookingConfirmationEmail(params: {
  booking: BookingRequestRow;
  settings: StudioSettingsRow;
  managementUrl: string;
}): Promise<EmailSendResult> {
  const templateKey =
    params.booking.status === "confirmed"
      ? "booking_confirmed"
      : "booking_received";

  const result = await sendBookingLifecycleEmail({
    templateKey,
    booking: params.booking,
    settings: params.settings,
    managementUrl: params.managementUrl,
    idempotencySuffix: "initial",
  });

  if (params.booking.status === "confirmed") {
    await scheduleBookingReminder({
      booking: params.booking,
      settings: params.settings,
      managementUrl: params.managementUrl,
    });
  }

  return result;
}

export async function sendInquiryAdminNotification(params: {
  inquiry: {
    id?: number;
    name: string;
    email: string;
    phone: string | null;
    category: string;
    subject: string;
    message: string;
  };
  settings: StudioSettingsRow;
}): Promise<EmailSendResult> {
  const toEmail =
    params.settings.adminNotificationEmail || params.settings.contactEmail;
  if (!toEmail) {
    return { sent: false, reason: "Admin notification email not configured" };
  }

  const tpl = await getTemplate("admin_new_enquiry");
  if (!tpl || !tpl.enabled) {
    return { sent: false, reason: "Admin enquiry alert disabled" };
  }

  const vars: Record<string, string> = {
    client_name: params.inquiry.name,
    client_email: params.inquiry.email,
    category: params.inquiry.category,
    enquiry_subject: params.inquiry.subject,
    enquiry_message: params.inquiry.message,
    studio_name: params.settings.studioName || "The Cuteticle Co.",
  };

  const subject = interpolate(tpl.subject, vars);
  const bodyText = interpolate(tpl.body, vars);
  const htmlBody = renderBrandedEmailHtml({
    studioName: params.settings.studioName || "The Cuteticle Co.",
    headline: "New Website Enquiry",
    bodyText,
  });

  return dispatchImmediateNotification({
    idempotencyKey: `inquiry:${params.inquiry.id ?? Date.now()}:admin_new_enquiry`,
    templateKey: "admin_new_enquiry",
    audience: "admin",
    recipientEmail: toEmail,
    recipientName: params.settings.founderName || "Diana Singh",
    subject,
    htmlBody,
    replyTo: params.inquiry.email,
  });
}

export async function processDueNotificationJobs(): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  const dueJobs = await db
    .select()
    .from(notificationJobsTable)
    .where(
      and(
        eq(notificationJobsTable.status, "scheduled"),
        lte(notificationJobsTable.scheduledFor, new Date()),
      ),
    )
    .limit(20);

  let processed = 0;
  let sent = 0;
  let failed = 0;

  for (const job of dueJobs) {
    // Atomic claim: prevents duplicate processing across concurrent workers
    const [claimed] = await db
      .update(notificationJobsTable)
      .set({
        status: "processing",
        attempts: sql`${notificationJobsTable.attempts} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationJobsTable.id, job.id),
          eq(notificationJobsTable.status, "scheduled"),
        ),
      )
      .returning();

    if (!claimed) continue;
    processed++;

    const delivery = await deliverViaResend({
      to: claimed.recipientEmail,
      subject: claimed.subject,
      html: claimed.htmlBody,
    });

    if (delivery.ok) {
      await db
        .update(notificationJobsTable)
        .set({
          status: "sent",
          providerMessageId: delivery.messageId ?? null,
          sentAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(notificationJobsTable.id, claimed.id));
      sent++;
    } else {
      await db
        .update(notificationJobsTable)
        .set({
          status: "failed",
          lastError: delivery.error ?? "Delivery failed",
          updatedAt: new Date(),
        })
        .where(eq(notificationJobsTable.id, claimed.id));
      failed++;
    }
  }

  return { processed, sent, failed };
}

export async function retryNotificationJobById(
  id: number,
): Promise<NotificationJobRow | null> {
  const [job] = await db
    .select()
    .from(notificationJobsTable)
    .where(eq(notificationJobsTable.id, id))
    .limit(1);

  if (!job) return null;

  const delivery = await deliverViaResend({
    to: job.recipientEmail,
    subject: job.subject,
    html: job.htmlBody,
  });

  const [updated] = await db
    .update(notificationJobsTable)
    .set({
      attempts: job.attempts + 1,
      status: delivery.ok ? "sent" : "failed",
      providerMessageId: delivery.ok ? (delivery.messageId ?? null) : job.providerMessageId,
      sentAt: delivery.ok ? new Date() : job.sentAt,
      lastError: delivery.ok ? null : (delivery.error ?? "Retry failed"),
      updatedAt: new Date(),
    })
    .where(eq(notificationJobsTable.id, id))
    .returning();

  return updated ?? null;
}
