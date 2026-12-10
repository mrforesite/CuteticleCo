import { processDueNotificationJobs } from "./emailNotifications";
import { logger } from "./logger";

const POLL_INTERVAL_MS = 60 * 1000; // Every 60 seconds
let started = false;

export function startNotificationWorker(): void {
  if (started) return;
  started = true;

  const tick = async () => {
    try {
      const result = await processDueNotificationJobs();
      if (result.processed > 0) {
        logger.info(result, "Processed scheduled notification jobs");
      }
    } catch (err) {
      logger.warn({ err }, "Notification worker poll error");
    }
  };

  // Run once shortly after startup, then every 60 seconds
  setTimeout(tick, 10_000);
  const timer = setInterval(tick, POLL_INTERVAL_MS);
  timer.unref();
}
