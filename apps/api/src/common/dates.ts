/*
 * YEH FILE KYA KARTI HAI: Tareekh sahi hai ya nahi, uska check.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - isDay: dekhta hai ki YYYY-MM-DD sach mein calendar ka din hai (31 February nahi chalega)
 */

/** A real calendar day like "2026-10-01"; "2026-02-31" has the shape but does not exist. */
export function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}
