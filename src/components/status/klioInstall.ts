/** Chart reference of the Klio operator. It is an OCI artifact, which the Headlamp App Catalog
 *  can't install (it adds a repository first, and that step doesn't support OCI), so the
 *  install guide shows a `helm` command instead. */
export const KLIO_CHART_OCI = 'oci://ghcr.io/cloudnative-pg/klio-operator-chart';

/** Namespace used in the command when the operator's own namespace isn't known yet; it is the
 *  one the Klio documentation uses. */
export const DEFAULT_OPERATOR_NAMESPACE = 'cnpg-system';

/** Whether the Prometheus Operator API (the `ServiceMonitor` kind) is available. `unknown` when
 *  the check couldn't be answered (still loading, discovery denied, network error). */
export type PrometheusOperatorState = 'present' | 'absent' | 'unknown';

/** Path of the API group that defines `ServiceMonitor`. API discovery is readable by every
 *  authenticated user, unlike listing CustomResourceDefinitions. */
export const PROMETHEUS_DISCOVERY_PATH = '/apis/monitoring.coreos.com/v1';

/**
 * Interprets the outcome of a GET on {@link PROMETHEUS_DISCOVERY_PATH}.
 * - a 404 means the API group doesn't exist: `absent`;
 * - an APIResourceList listing `servicemonitors`: `present`;
 * - a group that exists without that resource, or any other failure: `absent` / `unknown`.
 */
export function prometheusStateFromDiscovery(
  outcome: { body: unknown } | { status?: number }
): PrometheusOperatorState {
  if ('body' in outcome) {
    const resources = (outcome.body as { resources?: { name?: unknown }[] } | null)?.resources;
    if (!Array.isArray(resources)) {
      return 'unknown';
    }
    return resources.some(r => r?.name === 'servicemonitors') ? 'present' : 'absent';
  }
  return outcome.status === 404 ? 'absent' : 'unknown';
}

/** The chart's default (`prometheus.enable: true`) creates a ServiceMonitor, so it must be
 *  turned off unless we know the CRD exists. `false` is the safe choice: it installs anywhere. */
export function shouldEnablePrometheus(state: PrometheusOperatorState): boolean {
  return state === 'present';
}

export function buildKlioHelmInstall({
  namespace,
  prometheus,
}: {
  namespace: string | null;
  prometheus: boolean;
}): string {
  const ns = namespace || DEFAULT_OPERATOR_NAMESPACE;
  return [
    'helm install klio-operator \\',
    `  ${KLIO_CHART_OCI} \\`,
    `  --namespace ${ns} \\`,
    `  --set prometheus.enable=${prometheus}`,
  ].join('\n');
}
