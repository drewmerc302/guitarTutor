/** Words for what a file or a day looks like. The text of files themselves is made safe by `design/text`. */

/** A file size in words: "340 KB", "12.4 MB". */
export function sizeWords(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1000) return bytes === 1 ? "1 byte" : `${String(bytes)} bytes`;
  const [value, unit] = bytes < 1e6 ? [bytes / 1e3, "KB"] : [bytes / 1e6, "MB"];
  return `${String(Number(value.toFixed(1)))} ${unit}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** A day written for reading: "20 Dec 2026". Empty when `iso` is not a day. */
export function dayWords(iso: string | null): string {
  const found = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (found === null) return "";
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  const month0 = MONTHS[month - 1];
  if (month0 === undefined || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return "";
  return `${String(day)} ${month0} ${String(year)}`;
}
