// Klio Server health, derived from its pod.
//
// The Server CR's status carries no health information, so the pod the operator runs it in is
// the best signal available: a StatefulSet `<name>-klio` with a single replica, whose pod is
// labeled `klio.cnpg.io/klio-server=<name>`. Pod readiness is trusted as server readiness —
// the server container has no readiness probe yet, so today "Ready" means the process is
// running; once Klio adds a probe, the same check gets stricter with no change here.

/** Label the Klio operator puts on the server's StatefulSet, pod and PVCs. */
export const KLIO_SERVER_LABEL = 'klio.cnpg.io/klio-server';

export type KlioServerHealthState = 'ready' | 'starting' | 'failing' | 'not-deployed' | 'unknown';

export interface KlioServerHealth {
  state: KlioServerHealthState;
  /** Short reason, e.g. a container waiting reason (`CrashLoopBackOff`). */
  reason?: string;
  /** Longer human-readable explanation, when Kubernetes gave one. */
  message?: string;
}

/** The subset of a Pod's JSON this module reads. */
export interface PodLike {
  metadata: {
    name: string;
    namespace?: string;
    labels?: Record<string, string>;
    creationTimestamp?: string;
    deletionTimestamp?: string;
  };
  status?: {
    phase?: string;
    reason?: string;
    message?: string;
    conditions?: { type: string; status: string; reason?: string; message?: string }[];
    containerStatuses?: {
      name: string;
      restartCount?: number;
      state?: {
        waiting?: { reason?: string; message?: string };
        terminated?: { reason?: string; message?: string; exitCode?: number };
        running?: object;
      };
    }[];
  };
}

// Container waiting reasons that won't clear up on their own. Anything else
// (ContainerCreating, PodInitializing, ...) counts as still starting.
const FAILING_WAITING_REASONS = new Set([
  'CrashLoopBackOff',
  'ErrImagePull',
  'ImagePullBackOff',
  'InvalidImageName',
  'CreateContainerConfigError',
  'CreateContainerError',
  'RunContainerError',
]);

/**
 * The pod currently serving a Server among `pods` (all pods carrying its label): during a
 * rollout an old pod may still be terminating next to its replacement, so prefer pods that
 * aren't being deleted, then the newest.
 */
export function pickServerPod<P extends PodLike>(pods: P[]): P | undefined {
  return [...pods].sort((a, b) => {
    const aDeleting = a.metadata.deletionTimestamp ? 1 : 0;
    const bDeleting = b.metadata.deletionTimestamp ? 1 : 0;
    if (aDeleting !== bDeleting) {
      return aDeleting - bDeleting;
    }
    return (b.metadata.creationTimestamp ?? '').localeCompare(a.metadata.creationTimestamp ?? '');
  })[0];
}

/**
 * `pods` is every pod labeled for this Server, or `null` when the pod list isn't available
 * (still loading, or no permission to list pods).
 */
export function deriveKlioServerHealth(pods: PodLike[] | null): KlioServerHealth {
  if (pods === null) {
    return { state: 'unknown' };
  }
  const pod = pickServerPod(pods);
  if (!pod) {
    return {
      state: 'not-deployed',
      message:
        'No server pod. The operator may not have reconciled this Server yet, or rejected its ' +
        'spec — check the Klio operator logs.',
    };
  }
  if (pod.metadata.deletionTimestamp) {
    return { state: 'starting', reason: 'Terminating' };
  }

  const status = pod.status ?? {};
  const ready = status.conditions?.find(c => c.type === 'Ready')?.status === 'True';
  if (ready) {
    return { state: 'ready' };
  }

  for (const container of status.containerStatuses ?? []) {
    const waiting = container.state?.waiting;
    if (waiting?.reason && FAILING_WAITING_REASONS.has(waiting.reason)) {
      return { state: 'failing', reason: waiting.reason, message: waiting.message };
    }
  }

  if (status.phase === 'Failed') {
    return { state: 'failing', reason: status.reason ?? 'Failed', message: status.message };
  }

  const scheduled = status.conditions?.find(c => c.type === 'PodScheduled');
  if (scheduled?.status === 'False' && scheduled.reason === 'Unschedulable') {
    return { state: 'failing', reason: 'Unschedulable', message: scheduled.message };
  }

  const waiting = status.containerStatuses?.find(c => c.state?.waiting)?.state?.waiting;
  return {
    state: 'starting',
    reason: waiting?.reason ?? status.phase,
    message: waiting?.message,
  };
}

/** Groups pods by the Server they belong to, keyed `<namespace>/<server name>`. */
export function groupPodsByServer<P extends PodLike>(pods: P[]): Map<string, P[]> {
  const byServer = new Map<string, P[]>();
  for (const pod of pods) {
    const server = pod.metadata.labels?.[KLIO_SERVER_LABEL];
    if (!server) {
      continue;
    }
    const key = `${pod.metadata.namespace}/${server}`;
    byServer.set(key, [...(byServer.get(key) ?? []), pod]);
  }
  return byServer;
}

export const HEALTH_LABELS: Record<KlioServerHealthState, string> = {
  ready: 'Ready',
  starting: 'Starting',
  failing: 'Failing',
  'not-deployed': 'Not deployed',
  unknown: 'Unknown',
};

/** One-line text for a health value, e.g. `Failing: CrashLoopBackOff`. */
export function formatKlioServerHealth(health: KlioServerHealth): string {
  const label = HEALTH_LABELS[health.state];
  return health.reason && health.state !== 'ready' ? `${label}: ${health.reason}` : label;
}
