import { K8s } from '@kinvolk/headlamp-plugin/lib';
import { useMemo } from 'react';
import { Certificate, Issuer } from '../../resources/certManager';
import { CERT_MANAGER_CRD } from '../status/InstallGuide';
import { ExistingNames } from './plannedResources';

function namesIn(
  items: { getName(): string; getNamespace(): string }[] | null,
  error: unknown,
  namespace: string
): Set<string> | null {
  if (error || items === null) {
    return null;
  }
  return new Set(items.filter(i => i.getNamespace() === namespace).map(i => i.getName()));
}

/** Whether the cert-manager CRDs are installed; `null` while the CRD list is loading. */
export function useCertManagerCrdInstalled(): boolean | null {
  const [crds] = K8s.ResourceClasses.CustomResourceDefinition.useList();
  if (crds === null) {
    return null;
  }
  return crds.some(crd => crd.getName() === CERT_MANAGER_CRD);
}

/**
 * Live names of the Secrets, cert-manager Certificates and Issuers in `namespace`, for
 * `findNameConflicts`. A kind whose list fails (no RBAC, cert-manager not installed) is
 * `null`: the form can't pre-check it, but `createAllOrNothing` still refuses to overwrite.
 */
export function useExistingNames(namespace: string): ExistingNames {
  const [secrets, secretsError] = K8s.ResourceClasses.Secret.useList({ namespace });
  const [certificates, certificatesError] = Certificate.useList({ namespace });
  const [issuers, issuersError] = Issuer.useList({ namespace });

  return useMemo(
    () =>
      namespace
        ? {
            Secret: namesIn(secrets, secretsError, namespace),
            Certificate: namesIn(certificates, certificatesError, namespace),
            Issuer: namesIn(issuers, issuersError, namespace),
          }
        : {},
    [namespace, secrets, secretsError, certificates, certificatesError, issuers, issuersError]
  );
}
