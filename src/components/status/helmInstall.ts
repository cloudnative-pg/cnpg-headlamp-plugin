/**
 * Helm commands for the components the install guide offers, shown next to the App Catalog so
 * users can install from a terminal. The charts live in plain HTTP repositories; CloudNativePG and
 * cert-manager create their own namespace, so no separate `kubectl create namespace` is needed.
 *
 * The repository is given with `--repo` instead of `helm repo add`: nothing is registered on the
 * user's machine, so it can't clash with a repository they already have under the same name (the
 * CloudNativePG docs register `cnpg` with another URL) and the chart index is fetched afresh
 * instead of read from a stale local cache.
 */

import { DEFAULT_OPERATOR_NAMESPACE } from './klioInstall';

export const CNPG_NAMESPACE = 'cnpg-system';
export const CERT_MANAGER_NAMESPACE = 'cert-manager';

const CNPG_REPO = 'https://cloudnative-pg.io/charts/';
const JETSTACK_REPO = 'https://charts.jetstack.io';

export function buildCnpgHelmInstall(): string {
  return [
    'helm install cnpg cloudnative-pg \\',
    `  --repo ${CNPG_REPO} \\`,
    `  --namespace ${CNPG_NAMESPACE} \\`,
    '  --create-namespace',
  ].join('\n');
}

/** The plugin must run in the operator's namespace, which already exists, so there is no
 *  `--create-namespace`. */
export function buildBarmanHelmInstall(operatorNamespace: string | null): string {
  return [
    'helm install plugin-barman-cloud plugin-barman-cloud \\',
    `  --repo ${CNPG_REPO} \\`,
    `  --namespace ${operatorNamespace || DEFAULT_OPERATOR_NAMESPACE}`,
  ].join('\n');
}

export function buildCertManagerHelmInstall(): string {
  return [
    'helm install cert-manager cert-manager \\',
    `  --repo ${JETSTACK_REPO} \\`,
    `  --namespace ${CERT_MANAGER_NAMESPACE} \\`,
    '  --create-namespace \\',
    // The chart doesn't install its CRDs by default.
    '  --set crds.enabled=true',
  ].join('\n');
}
