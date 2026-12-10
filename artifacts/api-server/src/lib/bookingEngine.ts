import crypto from "crypto";
import type {
  BlockedTimeRow,
  BookingRequestRow,
  BusinessHourRow,
  DailyBreakRow,
  StudioSettingsRow,
} from "@workspace/db";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const ACTIVE_BOOKING_STATUSES = new Set([
  "pending",
  "confirmed",
  "rescheduled",
  "awaiting_payment",
  "payment_verification_in_progress",
]);

export const ALL_BOOKING_STATUSES = [
  "awaiting_payment",
  "payment_verification_in_progress",
  "pending",
  "confirmed",
  "completed",
  "cancelled",
  "expired",
  "rescheduled",
  "no_show",
  "requires_resolution",
] as const;

export const ALL_PAYMENT_STATUSES = [
  "not_initiated",
  "pending",
  "paid",
  "failed",
  "cancelled",
  "expired",
  "refund_pending",
  "refunded",
  "partially_refunded",
  "requires_review",
] as const;

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function minutesToTimeString(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTimeLabel(hhmm: string): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins == null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

/**
 * Convert a local wall-clock date/time in an IANA timezone to an exact UTC Date.
 */
export function zonedDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone = "America/Port_of_Spain",
): Date {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const [h, mi] = timeStr.split(":").map(Number);
  const utcGuess = new Date(Date.UTC(y, mo - 1, d, h, mi, 0, 0));

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(utcGuess).map((p) => [p.type, p.value]),
  );
  const zonedAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour === "24" ? 0 : parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );

  const offsetMs = zonedAsUtc - utcGuess.getTime();
  return new Date(utcGuess.getTime() - offsetMs);
}

export function getTodayDateString(timeZone = "America/Port_of_Spain"): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

export function getWeekdayForDate(dateStr: string): string {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  return WEEKDAYS[dt.getUTCDay()];
}

export function generateBookingReference(dateStr: string): string {
  const compact = dateStr.replace(/-/g, "");
  const suffix = crypto.randomInt(1000, 9999);
  return `CTC-${compact}-${suffix}`;
}

export function generateManagementToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export interface CalculatedSlot {
  startTime: string;
  endTime: string;
  startAtIso: string;
  endAtIso: string;
  label: string;
}

export interface AvailabilityResult {
  date: string;
  timezone: string;
  onlineBookingsEnabled: boolean;
  available: boolean;
  reason: string | null;
  slots: CalculatedSlot[];
}

export function calculateAvailableSlots(params: {
  date: string;
  durationMinutes: number;
  settings: StudioSettingsRow;
  blockedTimes: BlockedTimeRow[];
  existingBookings: BookingRequestRow[];
  excludeBookingId?: number;
}): AvailabilityResult {
  const {
    date,
    durationMinutes,
    settings,
    blockedTimes,
    existingBookings,
    excludeBookingId,
  } = params;
  const timezone = settings.timezone || "America/Port_of_Spain";

  if (!settings.onlineBookingsEnabled) {
    return {
      date,
      timezone,
      onlineBookingsEnabled: false,
      available: false,
      reason:
        "Online bookings are currently paused. Please reach out through our Contact page to enquire.",
      slots: [],
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return {
      date,
      timezone,
      onlineBookingsEnabled: true,
      available: false,
      reason: "Please select a valid date.",
      slots: [],
    };
  }

  const todayStr = getTodayDateString(timezone);
  if (date < todayStr) {
    return {
      date,
      timezone,
      onlineBookingsEnabled: true,
      available: false,
      reason: "Appointments cannot be booked in the past.",
      slots: [],
    };
  }

  const todayMs = zonedDateTimeToUtc(todayStr, "00:00", timezone).getTime();
  const requestedMs = zonedDateTimeToUtc(date, "00:00", timezone).getTime();
  const daysAhead = Math.round((requestedMs - todayMs) / (1000 * 60 * 60 * 24));
  const maxDays = settings.maxAdvanceBookingDays ?? 60;
  if (daysAhead > maxDays) {
    return {
      date,
      timezone,
      onlineBookingsEnabled: true,
      available: false,
      reason: `Appointments can be booked up to ${maxDays} days in advance.`,
      slots: [],
    };
  }

  const hoursList: BusinessHourRow[] = Array.isArray(settings.businessHours)
    ? settings.businessHours
    : [];
  const weekday = getWeekdayForDate(date);
  const dayHours = hoursList.find(
    (h) => h.day.toLowerCase() === weekday.toLowerCase(),
  );

  if (!dayHours || dayHours.isClosed || !dayHours.openTime || !dayHours.closeTime) {
    const noHoursConfigured = hoursList.length === 0;
    return {
      date,
      timezone,
      onlineBookingsEnabled: true,
      available: false,
      reason: noHoursConfigured
        ? "Studio business hours have not been published yet. Please send an enquiry to arrange your visit."
        : `The studio is closed on ${weekday}s.`,
      slots: [],
    };
  }

  const openMins = parseTimeToMinutes(dayHours.openTime);
  const closeMins = parseTimeToMinutes(dayHours.closeTime);
  if (openMins == null || closeMins == null || closeMins <= openMins) {
    return {
      date,
      timezone,
      onlineBookingsEnabled: true,
      available: false,
      reason: `No bookable hours are configured for ${weekday}.`,
      slots: [],
    };
  }

  const dayBlocks = blockedTimes.filter((b) => b.date === date);
  const fullDayBlock = dayBlocks.find((b) => !b.startTime || !b.endTime);
  if (fullDayBlock) {
    return {
      date,
      timezone,
      onlineBookingsEnabled: true,
      available: false,
      reason: fullDayBlock.reason
        ? `Unavailable on this date (${fullDayBlock.reason}).`
        : "This date is unavailable for bookings.",
      slots: [],
    };
  }

  const partialBlocks: Array<[number, number]> = [];
  for (const b of dayBlocks) {
    if (b.startTime && b.endTime) {
      const s = parseTimeToMinutes(b.startTime);
      const e = parseTimeToMinutes(b.endTime);
      if (s != null && e != null && e > s) partialBlocks.push([s, e]);
    }
  }

  const dailyBreaks: DailyBreakRow[] = Array.isArray(settings.dailyBreaks)
    ? settings.dailyBreaks
    : [];
  for (const br of dailyBreaks) {
    if (
      br.day.toLowerCase() === weekday.toLowerCase() ||
      br.day.toLowerCase() === "all"
    ) {
      const s = parseTimeToMinutes(br.startTime);
      const e = parseTimeToMinutes(br.endTime);
      if (s != null && e != null && e > s) partialBlocks.push([s, e]);
    }
  }

  const interval = Math.max(10, settings.slotIntervalMinutes || 30);
  const buffer = Math.max(0, settings.bufferMinutes || 0);
  const minNoticeMs = Math.max(0, settings.minBookingNoticeHours || 0) * 60 * 60 * 1000;
  const earliestAllowedMs = Date.now() + minNoticeMs;

  const activeBookings = existingBookings.filter(
    (b) =>
      b.id !== excludeBookingId &&
      ACTIVE_BOOKING_STATUSES.has(b.status) &&
      b.startAt != null &&
      b.endAt != null,
  );

  const slots: CalculatedSlot[] = [];

  for (
    let startMins = openMins;
    startMins + durationMinutes <= closeMins;
    startMins += interval
  ) {
    const endMins = startMins + durationMinutes;

    // Check against daily breaks & partial blocked windows
    const hitsBlock = partialBlocks.some(
      ([bs, be]) => startMins < be && endMins > bs,
    );
    if (hitsBlock) continue;

    const startTime = minutesToTimeString(startMins);
    const endTime = minutesToTimeString(endMins);
    const startUtc = zonedDateTimeToUtc(date, startTime, timezone);
    const endUtc = new Date(startUtc.getTime() + durationMinutes * 60 * 1000);

    // Prevent bookings in the past or inside minimum notice window
    if (startUtc.getTime() < earliestAllowedMs) continue;

    // Check overlap with existing active bookings (respecting both existing & new buffer)
    const candidateBufferedEnd = endUtc.getTime() + buffer * 60 * 1000;
    const candidateStartMs = startUtc.getTime();

    const overlapsBooking = activeBookings.some((existing) => {
      const existingStartMs = existing.startAt!.getTime();
      const existingBufferMs = Math.max(0, existing.bufferMinutes || 0) * 60 * 1000;
      const existingBufferedEnd = existing.endAt!.getTime() + existingBufferMs;
      return candidateStartMs < existingBufferedEnd && candidateBufferedEnd > existingStartMs;
    });

    if (overlapsBooking) continue;

    slots.push({
      startTime,
      endTime,
      startAtIso: startUtc.toISOString(),
      endAtIso: endUtc.toISOString(),
      label: formatTimeLabel(startTime),
    });
  }

  return {
    date,
    timezone,
    onlineBookingsEnabled: true,
    available: slots.length > 0,
    reason:
      slots.length === 0
        ? "No available appointment times remain on this date. Please try another day."
        : null,
    slots,
  };
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function toIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildCalendarIcs(
  booking: BookingRequestRow,
  studioName: string,
  address?: string | null,
): string {
  const start = booking.startAt ?? new Date();
  const end =
    booking.endAt ??
    new Date(start.getTime() + (booking.durationMinutes || 60) * 60 * 1000);
  const uid = `${booking.bookingReference || booking.id}@thecuteticleco`;
  const summary = `${booking.serviceName} — ${studioName}`;
  const descriptionParts = [
    `Booking Reference: ${booking.bookingReference || booking.id}`,
    `Service: ${booking.serviceName}`,
    `Category: ${booking.serviceCategory}`,
    `Status: ${booking.status}`,
  ];
  if (booking.priceLabel) {
    descriptionParts.push(`Price: ${booking.priceLabel}`);
  }

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//The Cuteticle Co.//Appointment Booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${toIcsUtc(new Date())}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`,
    ...(address ? [`LOCATION:${escapeIcsText(address)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.join("\r\n")}\r\n`;
}
