import { createHmac, timingSafeEqual } from "node:crypto";

/** Short-lived signatures keep the persistent secret out of HTTP queues/logs. */
export function calendarBackupAuthorized(
  authorization: string | null,
  secret: string,
  now = Date.now(),
) {
  const match = /^Bearer (\d{10})\.([a-f0-9]{64})$/i.exec(authorization || "");
  if (!secret || !match || Math.abs(now / 1000 - Number(match[1])) > 90)
    return false;
  const expected = createHmac("sha256", secret)
    .update(`calendar-backup:${match[1]}`)
    .digest();
  return timingSafeEqual(expected, Buffer.from(match[2], "hex"));
}
