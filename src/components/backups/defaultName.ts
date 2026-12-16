// Formats a date as the compact ISO8601 UTC timestamp used by `kubectl cnpg backup`
// (e.g. 20220102150405).
export function compactTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

// Default Backup name, same as `kubectl cnpg backup`: "<cluster>-<compact UTC timestamp>".
export function defaultBackupName(clusterName: string, date: Date): string {
  return `${clusterName}-${compactTimestamp(date)}`;
}
