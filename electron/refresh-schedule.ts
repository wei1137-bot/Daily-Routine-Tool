export const DAILY_REFRESH_MS = 24 * 60 * 60 * 1000

export function mostRecentActivity(...values: Array<string | undefined>) {
  const valid = values
    .map((value) => ({ value, timestamp: Date.parse(value ?? '') }))
    .filter((entry): entry is { value: string; timestamp: number } => Boolean(entry.value) && Number.isFinite(entry.timestamp))
    .sort((left, right) => right.timestamp - left.timestamp)
  return valid[0]?.value
}

export function refreshDue(values: Array<string | undefined>, now = Date.now(), interval = DAILY_REFRESH_MS) {
  const reference = mostRecentActivity(...values)
  if (!reference) return true
  return now - Date.parse(reference) >= interval
}
