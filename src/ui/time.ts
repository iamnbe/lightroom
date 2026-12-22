const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

/** "2 jam yang lalu", "kemarin", or "baru saja" within the last minute. */
export function relativeTime(then: number, now = Date.now()): string {
  const s = Math.round((then - now) / 1000)
  for (const [unit, size] of UNITS)
    if (Math.abs(s) >= size) return new Intl.RelativeTimeFormat('id', { numeric: 'auto' }).format(Math.trunc(s / size), unit)
  return 'baru saja'
}
