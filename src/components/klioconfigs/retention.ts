/** A tier's retention in words. Klio keeps the `latest` N backups; 0 or no policy at all
 *  disables retention, so every backup is kept. Kept free of Headlamp imports so it can be
 *  unit-tested without the Headlamp runtime. */
export function describeRetention(retention: { latest?: number } | undefined): string {
  const latest = retention?.latest ?? 0;
  if (latest <= 0) {
    return 'Keep all backups';
  }
  return latest === 1 ? 'Keep the latest backup' : `Keep the latest ${latest} backups`;
}
