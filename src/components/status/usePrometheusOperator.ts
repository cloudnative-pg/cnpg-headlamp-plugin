import { ApiProxy } from '@kinvolk/headlamp-plugin/lib';
import { useEffect, useState } from 'react';
import {
  PROMETHEUS_DISCOVERY_PATH,
  PrometheusOperatorState,
  prometheusStateFromDiscovery,
} from './klioInstall';

/**
 * Detects whether the cluster knows the `ServiceMonitor` kind, through API discovery rather
 * than by listing CustomResourceDefinitions (which needs cluster-scoped RBAC many users lack).
 * `unknown` while loading and whenever the check fails.
 */
export function usePrometheusOperator(): PrometheusOperatorState {
  const [state, setState] = useState<PrometheusOperatorState>('unknown');

  useEffect(() => {
    let cancelled = false;
    ApiProxy.request(PROMETHEUS_DISCOVERY_PATH)
      .then((body: unknown) => {
        if (!cancelled) {
          setState(prometheusStateFromDiscovery({ body }));
        }
      })
      .catch((error: { status?: number }) => {
        if (!cancelled) {
          setState(prometheusStateFromDiscovery({ status: error?.status }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
