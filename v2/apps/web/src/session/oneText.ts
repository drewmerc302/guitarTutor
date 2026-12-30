/** One value as one text, whatever order its parts are in. How the dots are labeled is a setting of the app, and no part of it. */
export const oneText = (value: unknown): string =>
  JSON.stringify(value, (k, v: unknown) => k === "labels" ? undefined : (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
