/** Words for what a file looks like. The text of files themselves is made safe by `design/text`. */

/** A file size in words: "340 KB", "12.4 MB". */
export function sizeWords(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1000) return bytes === 1 ? "1 byte" : `${String(bytes)} bytes`;
  const [value, unit] = bytes < 1e6 ? [bytes / 1e3, "KB"] : [bytes / 1e6, "MB"];
  return `${String(Number(value.toFixed(1)))} ${unit}`;
}

/** "1 file", "7 files". */
export const fileCount = (n: number): string => `${String(n)} file${n === 1 ? "" : "s"}`;
