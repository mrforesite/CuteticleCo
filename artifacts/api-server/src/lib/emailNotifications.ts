import type { BookingRequestRow, StudioSettingsRow } from "@workspace/db";
import { formatTimeLabel } from "./bookingEngine";
import { logger } from "./logger";

export interface EmailSendResult {
  sent: boolean;
  reason?: string;
}

export async function sendBookingConfirmationEmail(params: {
  booking: BookingRequestRow;
  settings: StudioSettingsRow;
  managementUrl: string;
}): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.BOOKING_FROM_EMAIL;

  if (!apiKey || !fromEmail) {
    return {
      sent: false,
      reason: "Email delivery is not configured yet",
    };
  }

  const { booking, settings, managementUrl } = params;
  const timeText = booking.startTime
    ? formatTimeLabel(booking.startTime)
    : booking.preferredTimeWindow;
  const statusLabel =
    booking.status === "confirmed"
      ? "Confirmed"
      : "Pending Studio Confirmation";

  const html = `
    <div style="font-family: Georgia, serif; color: #342B29; background: #FAF7F2; padding: 32px;">
      <div style="max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #EAD4D5; border-radius: 16px; padding: 32px;">
        <p style="font-size: 11px; letter-spacing: 2px; text-transform: uppercase; color: #C5A059; margin: 0 0 12px;">${settings.studioName}</p>
        <h1 style="font-size: 26px; font-weight: normal; margin: 0 0 16px;">Your appointment ${booking.status === "confirmed" ? "is confirmed" : "request was received"}</h1>
        <p style="font-family: sans-serif; font-size: 14px; line-height: 1.6; color: #574B47;">
          Hello ${booking.clientName}, thank you for choosing ${settings.studioName}.
        </p>
        <div style="font-family: sans-serif; font-size: 14px; background: #FAF7F2; border-radius: 12px; padding: 16px; margin: 20px 0;">
          <p style="margin: 4px 0;"><strong>Reference:</strong> ${booking.bookingReference}</p>
          <p style="margin: 4px 0;"><strong>Status:</strong> ${statusLabel}</p>
          <p style="margin: 4px 0;"><strong>Service:</strong> ${booking.serviceName}</p>
          <p style="margin: 4px 0;"><strong>Date &amp; Time:</strong> ${booking.preferredDate} at ${timeText} (${settings.timezone})</p>
          ${booking.priceLabel ? `<p style="margin: 4px 0;"><strong>Price:</strong> ${booking.priceLabel}</p>` : ""}
        </div>
        <p style="font-family: sans-serif; font-size: 14px; line-height: 1.6;">
          <a href="${managementUrl}" style="display: inline-block; background: #342B29; color: #FAF7F2; text-decoration: none; padding: 12px 22px; border-radius: 999px; font-size: 13px;">Manage Your Appointment</a>
        </p>
      </div>
    </div>
  `;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [booking.clientEmail],
        subject: `${settings.studioName} — Booking ${booking.bookingReference}`,
        html,
      }),
    });

    if (!res.ok) {
      logger.warn({ status: res.status }, "Confirmation email provider returned non-OK");
      return { sent: false, reason: "Email provider rejected request" };
    }

    return { sent: true };
  } catch (err) {
    logger.warn({ err }, "Failed to send booking confirmation email");
    return { sent: false, reason: "Email delivery error" };
  }
}

export async function sendInquiryAdminNotification(params: {
  inquiry: {
    name: string;
    email: string;
    phone: string | null;
    category: string;
    subject: string;
    message: string;
  };
  settings: StudioSettingsRow;
}): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.BOOKING_FROM_EMAIL;
  const toEmail = params.settings.contactEmail;

  if (!apiKey || !fromEmail || !toEmail) {
    return { sent: false, reason: "Admin email notification not configured" };
  }

  const { inquiry, settings } = params;
  const html = `
    <div style="font-family: sans-serif; color: #342B29; background: #FAF7F2; padding: 24px;">
      <div style="max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #EAD4D5; border-radius: 12px; padding: 24px;">
        <p style="font-size: 11px; letter-spacing: 2px; text-transform: uppercase; color: #C5A059; margin: 0 0 8px;">${settings.studioName} — New Enquiry</p>
        <h2 style="font-family: Georgia, serif; font-weight: normal; margin: 0 0 16px;">${inquiry.subject}</h2>
        <p style="margin: 4px 0;"><strong>From:</strong> ${inquiry.name} (${inquiry.email})</p>
        ${inquiry.phone ? `<p style="margin: 4px 0;"><strong>Phone:</strong> ${inquiry.phone}</p>` : ""}
        <p style="margin: 4px 0;"><strong>Category:</strong> ${inquiry.category}</p>
        <div style="margin-top: 16px; padding: 14px; background: #FAF7F2; border-radius: 8px; white-space: pre-line;">${inquiry.message}</div>
      </div>
    </div>
  `;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        reply_to: inquiry.email,
        subject: `[${inquiry.category}] ${inquiry.subject}`,
        html,
      }),
    });
    return { sent: res.ok };
  } catch (err) {
    logger.warn({ err }, "Failed to send inquiry admin email");
    return { sent: false };
  }
}
