/** What an item is, in the word its row shows and the songs are sorted out by: the versions of Guitar Pro are one type. */
export function itemType(source: string): string {
  if (source.startsWith("Guitar Pro")) return "Guitar Pro";
  if (source === "PDF") return "PDF tab";
  if (source === "Chord sheet") return "Chords";
  return source;
}

/** The types the songs are of, most songs first. */
export function typesIn(sources: readonly string[]): readonly { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const s of sources) counts.set(itemType(s), (counts.get(itemType(s)) ?? 0) + 1);
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}
