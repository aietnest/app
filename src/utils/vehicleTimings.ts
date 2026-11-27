// =========================================================
// AIET OFFICIAL VEHICLE TIMING SHEET
// Route 1: Mijar to Vidhyagiri Health Center
// Route 2: Health Center to Mijar
// =========================================================

export const MIJAR_TO_VIDHYAGIRI_TIMINGS = [
  '05:30 AM',
  '06:30 AM',
  '07:30 AM',
  '08:45 AM',
  '09:30 AM',
  '10:45 AM',
  '11:30 AM',
  '12:30 PM',
  '01:45 PM',
  '02:30 PM',
  '03:30 PM',
  '04:30 PM',
  '05:30 PM',
  '06:30 PM',
  '07:30 PM',
  '08:45 PM',
  '09:30 PM',
] as const;

export const HEALTH_CENTER_TO_MIJAR_TIMINGS = [
  '07:00 AM',
  '08:15 AM',
  '09:15 AM',
  '10:00 AM',
  '11:45 AM',
  '12:45 PM',
  '02:00 PM',
  '03:45 PM',
  '05:15 PM',
  '06:10 PM',
  '07:00 PM',
  '08:00 PM',
  '09:00 PM',
] as const;

export type MijarToVidyagiriTiming = typeof MIJAR_TO_VIDHYAGIRI_TIMINGS[number];
export type HealthCenterToMijarTiming = typeof HEALTH_CENTER_TO_MIJAR_TIMINGS[number];

/**
 * Converts "08:45 AM" or "02:30 PM" to minutes from midnight
 */
export function timeStringToMinutes(timeStr: string): number {
  const clean = timeStr.trim().toUpperCase();
  const match = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridian = match[3];
  if (meridian === 'PM' && hours < 12) hours += 12;
  if (meridian === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

/**
 * Finds the upcoming departure slot from the given timings list relative to now
 */
export function findNextDeparture(timings: readonly string[]): {
  next: string;
  isDeparted: boolean;
  diffMinutes: number;
} {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  for (const time of timings) {
    const mins = timeStringToMinutes(time);
    if (mins >= currentMinutes) {
      return { next: time, isDeparted: false, diffMinutes: mins - currentMinutes };
    }
  }

  // All departures for today have passed - next is first departure tomorrow
  const firstMins = timeStringToMinutes(timings[0]);
  const diffUntilTomorrow = 24 * 60 - currentMinutes + firstMins;
  return { next: timings[0], isDeparted: true, diffMinutes: diffUntilTomorrow };
}
