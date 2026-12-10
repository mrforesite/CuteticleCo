import { processDueNotificationJobs } from "./emailNotifications";
import { logger } from "./logger";
import { reconcilePendingPaymentsAndReservations } from "./paymentVerification";

const POLL_INTERVAL_MS = 60 * 1000; // Every 60 seconds
let started = false;

export function startNotificationWorker(): void {
  if (started) return;
  started = true;

  const tick = async () => {
    try {
      const notifResult = await processDueNotificationJobs();
      if (notifResult.processed > 0) {
        logger.info(notifResult, "Processed scheduled notification jobs");
      }
    } catch (err) {
      logger.warn({ err }, "Notification worker poll error");
    }

    try {
      const payResult = await reconcilePendingPaymentsAndReservations();
      if (payResult.checked > 0 || payResult.expired > 0) {
        logger.info(payResult, "Reconciled pending payments and reservations");
      }
    } catch (err) {
      logger.warn({ err }, "Payment reconciliation poll error");
    }
  };

  // Run once shortly after startup, then every 60 seconds
  setTimeout(tick, 10_000);
  const timer = setInterval(tick, POLL_INTERVAL_MS);
  timer.unref();
}
