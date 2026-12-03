import type { AppSettings } from "./types";

/**
 * Campus configuration defaults.
 *
 * Settings live in the `app_settings` table and are delivered to the browser as
 * part of the role-scoped snapshot; this module only supplies the fallback used
 * before an administrator has saved anything, and the derived helpers that both
 * the server and the UI need to agree on.
 */

export const DEFAULT_SETTINGS: AppSettings = {
  campusName: "Dev Sanskriti Vishwavidyalaya",
  campusAddress: "Gayatrikunj–Shantikunj, Haridwar, Uttarakhand 249411",
  contactEmail: "security@dsvv.edu.in",
  securityDeskPhone: "1800-000-000",
  visitingHoursFrom: "00:00",
  visitingHoursTo: "23:59",
  maxVisitorsPerBooking: 20,
  advanceBookingDays: 90,
  defaultMeetingMinutes: 30,
  requireIdProof: true,
  requireVehicleDetails: true,
  autoExpireHours: 24,
  allowedVisitorTypes: [
    "Visitor",
    "Prospective Student",
    "Parent/Guardian",
    "Academic Visitor",
    "Researcher",
    "Institutional Delegate",
    "Alumni",
    "Guest",
    "Vendor",
    "Official",
    "Interview Candidate",
    "Other",
  ],
  notifyRequests: true,
  notifyGate: true,
  notifyIncidents: true,
};

/** `00:00`–`23:59` as minutes past midnight, for slot filtering. */
export function visitingWindow(settings: AppSettings): { from: number; to: number } {
  const from = toMinutes(settings.visitingHoursFrom);
  const rawTo = toMinutes(settings.visitingHoursTo);
  return { from, to: rawTo >= 23 * 60 + 59 ? 24 * 60 : rawTo };
}

/**
 * When a visitor pass stops being admissible.
 *
 * Keeps the pass valid through at least the end of `visitDate` (IST) or
 * `slot + graceHours`, whichever is later, while `verifyPass` enforces
 * same-day / date rules cleanly in Asia/Kolkata.
 */
export function passExpiryFor(
  visitDate: string,
  visitTime: string,
  graceHours: number,
): string {
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/.test(visitTime) ? visitTime : "00:00";
  const slot = new Date(`${visitDate}T${hhmm}:00+05:30`);
  if (Number.isNaN(slot.getTime())) {
    // An unparseable slot must not produce a pass that never expires.
    return new Date(Date.now() + Math.max(1, graceHours) * 3_600_000).toISOString();
  }
  const dayEnd = new Date(`${visitDate}T23:59:59+05:30`);
  const graceEnd = slot.getTime() + Math.max(1, graceHours) * 3_600_000;
  const effectiveMs = Number.isNaN(dayEnd.getTime())
    ? graceEnd
    : Math.max(graceEnd, dayEnd.getTime());
  return new Date(effectiveMs).toISOString();
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h)) return 0;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

export function fromMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${`${h}`.padStart(2, "0")}:${`${m}`.padStart(2, "0")}`;
}
