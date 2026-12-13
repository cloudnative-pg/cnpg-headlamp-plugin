import { K8s } from '@kinvolk/headlamp-plugin/lib';
import { StatusLabel } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import Tooltip from '@mui/material/Tooltip';
import { useMemo } from 'react';
import { KlioServer } from '../../resources/klioServer';
import {
  deriveKlioServerHealth,
  formatKlioServerHealth,
  groupPodsByServer,
  KLIO_SERVER_LABEL,
  KlioServerHealth,
  PodLike,
} from './health';

export type Pod = InstanceType<typeof K8s.ResourceClasses.Pod>;

const STATUS_COLORS: Record<KlioServerHealth['state'], 'success' | 'warning' | 'error' | ''> = {
  ready: 'success',
  starting: 'warning',
  failing: 'error',
  'not-deployed': 'warning',
  unknown: '',
};

export function KlioServerHealthLabel({ health }: { health: KlioServerHealth }) {
  if (health.state === 'unknown') {
    return <>-</>;
  }
  const label = (
    <StatusLabel status={STATUS_COLORS[health.state]}>{formatKlioServerHealth(health)}</StatusLabel>
  );
  return health.message ? (
    <Tooltip title={health.message}>
      <span>{label}</span>
    </Tooltip>
  ) : (
    label
  );
}

/**
 * Health of every Klio Server from a single cluster-wide pod watch (pods carrying the
 * operator's server label), instead of one query per list row. Returns a lookup by Server.
 */
export function useKlioServerHealthLookup(): (server: KlioServer) => KlioServerHealth {
  const [pods, error] = K8s.ResourceClasses.Pod.useList({ labelSelector: KLIO_SERVER_LABEL });
  const byServer = useMemo(
    () => groupPodsByServer((pods ?? []).map(p => p.jsonData as PodLike)),
    [pods]
  );
  return (server: KlioServer) =>
    deriveKlioServerHealth(
      error || pods === null
        ? null
        : byServer.get(`${server.getNamespace()}/${server.getName()}`) ?? []
    );
}

/** The pods of one Server (normally one) and its derived health. */
export function useKlioServerPods(server: KlioServer): {
  pods: Pod[] | null;
  health: KlioServerHealth;
} {
  const [pods, error] = K8s.ResourceClasses.Pod.useList({
    namespace: server.getNamespace(),
    labelSelector: `${KLIO_SERVER_LABEL}=${server.getName()}`,
  });
  const available = error ? null : pods;
  const health = useMemo(
    () => deriveKlioServerHealth(available ? available.map(p => p.jsonData as PodLike) : null),
    [available]
  );
  return { pods: available, health };
}
