/** A tier's retention in words. Klio keeps either the `latest` N backups or the backups
 *  needed to recover within `recoveryWindowDays` (mutually exclusive); unset or 0 disables
 *  retention, so every backup is kept. Kept free of Headlamp imports so it can be unit-tested without the
 *  Headlamp runtime. */
export function describeRetention(
  retention: { latest?: number; recoveryWindowDays?: number } | undefined
): string {
  const latest = retention?.latest ?? 0;
  const days = retention?.recoveryWindowDays ?? 0;
  const parts: string[] = [];
  if (latest > 0) {
    parts.push(latest === 1 ? 'Keep the latest backup' : `Keep the latest ${latest} backups`);
  }
  if (days > 0) {
    parts.push(
      `${parts.length ? 'keep' : 'Keep'} a ${days === 1 ? '1-day' : `${days}-day`} recovery window`
    );
  }
  return parts.length ? parts.join(', ') : 'Keep all backups';
}
