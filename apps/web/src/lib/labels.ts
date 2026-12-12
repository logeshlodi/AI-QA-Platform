/** "22 Nov 09:30": short enough for a chart axis, in UTC like every time on the dashboard. */
export function shortLabel(iso: string): string {
  const d = new Date(iso);
  const month = d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${month} ${hh}:${mm}`;
}
