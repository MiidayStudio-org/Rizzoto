/*
 * YEH FILE KYA KARTI HAI: Hotel ki tareekhon ke helpers. Hotel mein din ginte hain, ghante nahi.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - hotelDate: YYYY-MM-DD text ko check karke date banata hai; galat ho to error deta hai
 * - hotelDateKey: date ko wapas YYYY-MM-DD text banata hai
 * - addHotelDays: hotel ki date mein din jodta hai
 * - hotelNights: check-in aur checkout ke beech ki raatein ginta hai
 * - hotelToday: hotel ke timezone mein aaj ki tareekh deta hai
 * - value: tareekh ke tukdon mein se saal, mahina ya din nikaalta hai
 */

/** Hotel dates are calendar dates in the property's timezone, not timestamps. */
export function hotelDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use a date in YYYY-MM-DD format');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new Error('Invalid calendar date');
  return date;
}

export const hotelDateKey = (date: Date) => date.toISOString().slice(0, 10);
export const addHotelDays = (date: Date, days: number) =>
  new Date(date.getTime() + days * 86_400_000);
export const hotelNights = (arrival: Date, departure: Date) =>
  Math.round((departure.getTime() - arrival.getTime()) / 86_400_000);

export function hotelToday(timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
