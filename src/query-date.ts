// Obsidian stores wall-clock values without a time zone. Use UTC as a
// calendar coordinate so local DST transitions cannot shift the date or time.
export const DAY = 86_400_000;

export function queryTimestamp(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?)?$/.test(value)) return;
  const timestamp = Date.parse(value.length === 10 ? value : value + "Z");
  if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(value)) return timestamp;
}
