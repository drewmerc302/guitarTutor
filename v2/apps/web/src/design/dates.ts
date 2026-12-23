/** The one place a date is written for a person to read or hear (04 section 6.2). */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * A day written year, month, day with leading zeros: "2026-12-20". With `weekday`, its short name
 * comes first: "Mon 2026-12-21". Empty when `iso` is not a day.
 */
export function dateWords(iso: string | null, weekday = false): string {
  const found = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (found === null) return "";
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return "";
  const written = `${String(found[1])}-${String(found[2])}-${String(found[3])}`;
  return weekday ? `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? ""} ${written}` : written;
}
