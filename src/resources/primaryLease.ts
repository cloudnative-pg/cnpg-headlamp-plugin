/**
 * Reading of the primary lease, the `Lease` named after the Cluster that the primary's instance
 * manager keeps renewing (CloudNativePG 1.30+). Free of `@kinvolk/headlamp-plugin` imports so it
 * can be unit-tested, like `status.ts`.
 */

/** The value of the `cnpg.io/position` annotation of the lease (CloudNativePG 1.31+). */
export interface LeasePosition {
  lsn?: string;
  timeline?: number;
  state: string;
  pod?: string;
}

export const LEASE_POSITION_ANNOTATION = 'cnpg.io/position';

export function parseLeasePosition(value: string | undefined): LeasePosition | null {
  if (!value) {
    return null;
  }
  try {
    const parsed = JSON.parse(value);
    return typeof parsed?.state === 'string' ? (parsed as LeasePosition) : null;
  } catch {
    return null;
  }
}

/**
 * - `waiting`: held, but no renewal has been observed yet, so nothing says the holder is alive
 * - `beating`: a renewal was observed within the lease duration
 * - `silent`: no renewal observed for longer than the lease duration
 * - `released`: nobody holds the lease
 */
export type HeartbeatState = 'waiting' | 'beating' | 'silent' | 'released';

export function heartbeatState({
  holder,
  durationSeconds,
  beats,
  secondsUnchanged,
}: {
  holder: string | undefined;
  durationSeconds: number;
  /** Renewals observed since we started watching. */
  beats: number;
  /** How long `renewTime` has not changed, measured on our own clock. */
  secondsUnchanged: number;
}): HeartbeatState {
  if (!holder) {
    return 'released';
  }
  if (secondsUnchanged > durationSeconds) {
    return 'silent';
  }
  return beats > 0 ? 'beating' : 'waiting';
}

export function describePosition(position: LeasePosition): string {
  const parts: string[] = [];
  if (position.lsn) {
    parts.push(`LSN ${position.lsn}`);
  }
  if (position.timeline) {
    parts.push(`timeline ${position.timeline}`);
  }
  parts.push(position.state);
  return parts.join(', ');
}
