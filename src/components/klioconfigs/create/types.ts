import { KlioFileReferenceState, KlioTlsIdentityFormState } from '../../common/klioSecretRefs';
import { ExistingNames } from '../../common/plannedResources';
import { klioCertManagerNames, KlioTlsMode } from '../../klioservers/create/types';

export type KlioConfigMode = 'standard' | 'read-only';

export type { KlioFileReferenceState, KlioTlsIdentityFormState };

export interface KlioConfigCreateFormState {
  namespace: string;
  name: string;
  /** A Klio Server in the same namespace, picked to fill in the address (and, with generated
   *  TLS, to find its CAs). Empty for a server elsewhere, typed in by address. */
  serverName: string;
  serverAddress: string;
  tlsMode: KlioTlsMode;
  clientIdentity: KlioTlsIdentityFormState;
  serverCa: KlioFileReferenceState;
  clusterName: string;
  mode: KlioConfigMode;
  /** `retention.latest` per tier, as typed: '' leaves the policy unset. */
  tier1RetentionLatest: string;
  /** `retention.recoveryWindowDays` per tier, as typed: '' leaves it unset. */
  tier1RetentionDays: string;
  tier2EnableBackup: boolean;
  tier2EnableRecovery: boolean;
  tier2RetentionLatest: string;
  tier2RetentionDays: string;
}

export function defaultKlioConfigFormState(): KlioConfigCreateFormState {
  return {
    namespace: '',
    name: '',
    serverName: '',
    serverAddress: '',
    tlsMode: 'cert-manager',
    clientIdentity: { secretName: '', certPath: '', keyPath: '' },
    serverCa: { secretName: '', path: '' },
    clusterName: '',
    mode: 'standard',
    tier1RetentionLatest: '',
    tier1RetentionDays: '',
    tier2EnableBackup: false,
    tier2EnableRecovery: false,
    tier2RetentionLatest: '',
    tier2RetentionDays: '',
  };
}

/** `retention` for one tier: Klio keeps the `latest` N backups or the backups needed to
 *  recover within `recoveryWindowDays` (the CRD allows at most one). `latest: 0` disables
 *  retention (everything is kept), the same as leaving it unset. */
function buildRetention(
  latest: string,
  days: string
): { latest?: number; recoveryWindowDays?: number } | undefined {
  const retention = {
    ...(latest.trim() && { latest: Number(latest) }),
    ...(days.trim() && { recoveryWindowDays: Number(days) }),
  };
  return Object.keys(retention).length ? retention : undefined;
}

/** The address clients use for a Server in `namespace`: its Service is named after it, and
 *  `<name>.<namespace>` is one of the DNS names of the generated server certificate. */
export function klioServerAddress(serverName: string, namespace: string): string {
  return `${serverName}.${namespace}`;
}

export function klioClientCertificateName(configName: string): string {
  return `${configName}-client-tls`;
}

/**
 * The client certificate generated for this config, issued by the picked server's client CA.
 * Klio authenticates clients by Common Name `<user>@<clusterName>`: the host part must match
 * spec.clusterName, which is what ties the certificate to this cluster.
 */
export function buildKlioConfigCertificates(state: KlioConfigCreateFormState): object[] {
  if (state.tlsMode !== 'cert-manager') {
    return [];
  }
  const name = klioClientCertificateName(state.name);
  return [
    {
      apiVersion: 'cert-manager.io/v1',
      kind: 'Certificate',
      metadata: { name, namespace: state.namespace },
      spec: {
        secretName: name,
        commonName: `klio@${state.clusterName}`,
        duration: '2160h', // 90d
        renewBefore: '360h', // 15d
        isCA: false,
        usages: ['client auth'],
        issuerRef: {
          name: klioCertManagerNames(state.serverName).clientCaIssuer,
          kind: 'Issuer',
          group: 'cert-manager.io',
        },
      },
    },
  ];
}

function effectiveTls(state: KlioConfigCreateFormState): {
  clientIdentity: KlioTlsIdentityFormState;
  serverCa: KlioFileReferenceState;
} {
  if (state.tlsMode === 'cert-manager') {
    return {
      clientIdentity: {
        secretName: klioClientCertificateName(state.name),
        certPath: 'tls.crt',
        keyPath: 'tls.key',
      },
      serverCa: { secretName: klioCertManagerNames(state.serverName).serverCa, path: 'ca.crt' },
    };
  }
  return { clientIdentity: state.clientIdentity, serverCa: state.serverCa };
}

/**
 * In generated-TLS mode, the picked server must have been set up the way the Server form's
 * cert-manager option does it: its client CA Issuer signs our certificate, and its server CA
 * Secret is what the instances trust. Kinds that couldn't be listed don't block.
 */
export function getKlioConfigServerSetupErrors(
  state: KlioConfigCreateFormState,
  existing: ExistingNames
): string[] {
  if (state.tlsMode !== 'cert-manager' || !state.serverName) {
    return [];
  }
  const names = klioCertManagerNames(state.serverName);
  const missing: string[] = [];
  if (existing.Issuer && !existing.Issuer.has(names.clientCaIssuer)) {
    missing.push(`Issuer "${names.clientCaIssuer}"`);
  }
  if (existing.Secret && !existing.Secret.has(names.serverCa)) {
    missing.push(`Secret "${names.serverCa}"`);
  }
  return missing.length === 0
    ? []
    : [
        `Server "${state.serverName}" has no generated certificates (missing ${missing.join(
          ' and '
        )}): use existing Secrets for TLS.`,
      ];
}

// Builds the PluginConfiguration manifest from form state — shared by the YAML preview and the
// actual submit so the two can never drift apart.
export function buildKlioConfigManifest(state: KlioConfigCreateFormState) {
  const tls = effectiveTls(state);
  const spec: Record<string, any> = {
    serverAddress: state.serverAddress,
    tls: {
      clientIdentity: {
        certPath: tls.clientIdentity.certPath,
        keyPath: tls.clientIdentity.keyPath,
        volume: { secret: { secretName: tls.clientIdentity.secretName } },
      },
      // Only the CA certificate is projected: a CA Secret issued by cert-manager also holds
      // the CA's private key, which must not reach the PostgreSQL pods.
      serverCa: {
        path: tls.serverCa.path,
        volume: {
          secret: {
            secretName: tls.serverCa.secretName,
            items: [{ key: tls.serverCa.path, path: tls.serverCa.path }],
          },
        },
      },
    },
    clusterName: state.clusterName,
    mode: state.mode,
  };

  // mode is immutable: read-only configs recover from Tier 2 only — no tier1, no tier2 backups.
  const tier1Retention = buildRetention(state.tier1RetentionLatest, state.tier1RetentionDays);
  const tier2Retention = buildRetention(state.tier2RetentionLatest, state.tier2RetentionDays);
  if (state.mode === 'read-only') {
    spec.tier2 = { enableRecovery: true, ...(tier2Retention && { retention: tier2Retention }) };
  } else {
    if (tier1Retention) {
      spec.tier1 = { retention: tier1Retention };
    }
    // The CRD rejects a tier2 block with neither backup nor recovery enabled, so retention
    // alone never creates one.
    if (state.tier2EnableBackup || state.tier2EnableRecovery) {
      spec.tier2 = {
        ...(state.tier2EnableBackup && { enableBackup: true }),
        ...(state.tier2EnableRecovery && { enableRecovery: true }),
        ...(tier2Retention && { retention: tier2Retention }),
      };
    }
  }

  return {
    apiVersion: 'klio.cnpg.io/v1alpha1',
    kind: 'PluginConfiguration',
    metadata: { name: state.name, namespace: state.namespace },
    spec,
  };
}

export interface KlioConfigSummary {
  name: string;
  server: string;
  tls: string;
  cluster: string;
  mode: string;
  tier2: string;
}

export function deriveKlioConfigSummary(state: KlioConfigCreateFormState): KlioConfigSummary {
  const tier2 =
    state.mode === 'read-only'
      ? 'Recovery'
      : [state.tier2EnableBackup ? 'Backup' : '', state.tier2EnableRecovery ? 'Recovery' : '']
          .filter(Boolean)
          .join(' + ') || 'Disabled';
  return {
    name: state.name || '-',
    server: state.serverAddress || '-',
    tls: state.tlsMode === 'cert-manager' ? 'Generated (cert-manager)' : 'Existing Secrets',
    cluster: state.clusterName || '-',
    mode: state.mode,
    tier2,
  };
}

const NON_NEGATIVE_INT_PATTERN = /^(0|[1-9][0-9]*)$/;
const POSITIVE_INT_PATTERN = /^[1-9][0-9]*$/;

function checkRetention(latest: string, days: string, errors: string[], tier: string) {
  if (latest.trim() && !NON_NEGATIVE_INT_PATTERN.test(latest.trim())) {
    errors.push(`${tier} retention must be a whole number.`);
  }
  if (days.trim() && !POSITIVE_INT_PATTERN.test(days.trim())) {
    errors.push(`${tier} recovery window must be a whole number of days, at least 1.`);
  }
  // The CRD allows at most one of `latest` and `recoveryWindowDays`.
  if (latest.trim() && days.trim()) {
    errors.push(
      `${tier} retention can set either the backups to keep or a recovery window, not both.`
    );
  }
}

export function getKlioConfigValidationErrors(state: KlioConfigCreateFormState): string[] {
  const errors: string[] = [];
  if (!state.namespace) {
    errors.push('Namespace is required.');
  }
  if (!state.name) {
    errors.push('Name is required.');
  }
  if (!state.serverAddress.trim()) {
    errors.push('Server address is required.');
  }
  if (state.tlsMode === 'cert-manager') {
    if (!state.serverName) {
      errors.push('Pick a Klio Server in this namespace to generate the client certificate.');
    }
  } else {
    if (
      !state.clientIdentity.secretName ||
      !state.clientIdentity.certPath ||
      !state.clientIdentity.keyPath
    ) {
      errors.push('Client identity is required.');
    }
    if (!state.serverCa.secretName || !state.serverCa.path) {
      errors.push('Server CA is required.');
    }
  }
  if (!state.clusterName.trim()) {
    errors.push('Cluster name is required.');
  }
  if (state.mode === 'read-only') {
    if (state.tier1RetentionLatest.trim() || state.tier1RetentionDays.trim()) {
      errors.push('Tier 1 is not allowed in read-only mode.');
    }
    if (state.tier2EnableBackup) {
      errors.push('Tier 2 backups are not allowed in read-only mode.');
    }
  } else {
    checkRetention(state.tier1RetentionLatest, state.tier1RetentionDays, errors, 'Tier 1');
  }
  checkRetention(state.tier2RetentionLatest, state.tier2RetentionDays, errors, 'Tier 2');
  return errors;
}
