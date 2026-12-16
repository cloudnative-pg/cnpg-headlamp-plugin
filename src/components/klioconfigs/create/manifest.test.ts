import { describe, expect, it } from 'vitest';
import {
  buildKlioConfigCertificates,
  buildKlioConfigManifest,
  defaultKlioConfigFormState,
  deriveKlioConfigSummary,
  getKlioConfigServerSetupErrors,
  getKlioConfigValidationErrors,
} from './types';

function baseState() {
  return {
    ...defaultKlioConfigFormState(),
    namespace: 'default',
    name: 'client-config-example-plugin',
    serverAddress: 'server-sample.default',
    tlsMode: 'existing' as const,
    clientIdentity: { secretName: 'client-sample-tls', certPath: 'tls.crt', keyPath: 'tls.key' },
    serverCa: { secretName: 'server-sample-tls', path: 'ca.crt' },
    clusterName: 'cluster-example',
  };
}

describe('buildKlioConfigManifest', () => {
  it('builds a minimal standard config', () => {
    expect(buildKlioConfigManifest(baseState())).toMatchObject({
      apiVersion: 'klio.cnpg.io/v1alpha1',
      kind: 'PluginConfiguration',
      metadata: { name: 'client-config-example-plugin', namespace: 'default' },
      spec: {
        serverAddress: 'server-sample.default',
        clusterName: 'cluster-example',
        mode: 'standard',
        tls: {
          clientIdentity: {
            certPath: 'tls.crt',
            keyPath: 'tls.key',
            volume: { secret: { secretName: 'client-sample-tls' } },
          },
          serverCa: {
            path: 'ca.crt',
            volume: {
              secret: {
                secretName: 'server-sample-tls',
                items: [{ key: 'ca.crt', path: 'ca.crt' }],
              },
            },
          },
        },
      },
    });
    expect(buildKlioConfigManifest(baseState()).spec).not.toHaveProperty('tier1');
    expect(buildKlioConfigManifest(baseState()).spec).not.toHaveProperty('tier2');
  });

  it('emits tier1/tier2 retention and flags when set', () => {
    const manifest = buildKlioConfigManifest({
      ...baseState(),
      tier1RetentionLatest: '5',
      tier2EnableBackup: true,
      tier2EnableRecovery: true,
      tier2RetentionLatest: '30',
    });
    expect(manifest.spec.tier1).toEqual({ retention: { latest: 5 } });
    expect(manifest.spec.tier2).toEqual({
      enableBackup: true,
      enableRecovery: true,
      retention: { latest: 30 },
    });
  });

  it('emits retention.recoveryWindowDays', () => {
    expect(
      buildKlioConfigManifest({ ...baseState(), tier1RetentionDays: '14' }).spec.tier1
    ).toEqual({ retention: { recoveryWindowDays: 14 } });
  });

  it('keeps 0 as an explicit "keep everything" policy', () => {
    expect(
      buildKlioConfigManifest({ ...baseState(), tier1RetentionLatest: '0' }).spec.tier1
    ).toEqual({ retention: { latest: 0 } });
  });

  it('never emits a tier2 block with neither backup nor recovery (the CRD rejects it)', () => {
    expect(
      buildKlioConfigManifest({ ...baseState(), tier2RetentionLatest: '7' }).spec
    ).not.toHaveProperty('tier2');
  });

  it('forces recovery-only tier2 without tier1 for read-only mode', () => {
    const manifest = buildKlioConfigManifest({ ...baseState(), mode: 'read-only' });
    expect(manifest.spec).not.toHaveProperty('tier1');
    expect(manifest.spec.tier2).toEqual({ enableRecovery: true });
  });

  it('leaves walPrefetch and pprof to the YAML editor', () => {
    expect(buildKlioConfigManifest(baseState()).spec).not.toHaveProperty('walPrefetch');
    expect(buildKlioConfigManifest(baseState()).spec).not.toHaveProperty('pprof');
  });
});

describe('generated client certificate', () => {
  const state = {
    ...baseState(),
    tlsMode: 'cert-manager' as const,
    serverName: 'server-sample',
  };

  it('is the default TLS mode', () => {
    expect(defaultKlioConfigFormState().tlsMode).toBe('cert-manager');
  });

  it('matches the Klio sample: CN klio@<cluster>, issued by the server client CA', () => {
    expect(buildKlioConfigCertificates(state)).toEqual([
      {
        apiVersion: 'cert-manager.io/v1',
        kind: 'Certificate',
        metadata: { name: 'client-config-example-plugin-client-tls', namespace: 'default' },
        spec: {
          secretName: 'client-config-example-plugin-client-tls',
          commonName: 'klio@cluster-example',
          duration: '2160h',
          renewBefore: '360h',
          isCA: false,
          usages: ['client auth'],
          issuerRef: {
            name: 'server-sample-client-ca-issuer',
            kind: 'Issuer',
            group: 'cert-manager.io',
          },
        },
      },
    ]);
    expect(buildKlioConfigManifest(state).spec.tls).toEqual({
      clientIdentity: {
        certPath: 'tls.crt',
        keyPath: 'tls.key',
        volume: { secret: { secretName: 'client-config-example-plugin-client-tls' } },
      },
      serverCa: {
        path: 'ca.crt',
        volume: {
          secret: {
            secretName: 'server-sample-server-ca',
            items: [{ key: 'ca.crt', path: 'ca.crt' }],
          },
        },
      },
    });
  });

  it('requires a server in the namespace, but no TLS secrets', () => {
    expect(getKlioConfigValidationErrors(state)).toEqual([]);
    expect(getKlioConfigValidationErrors({ ...state, serverName: '' })).toEqual([
      'Pick a Klio Server in this namespace to generate the client certificate.',
    ]);
  });

  it('flags a server that was not set up with generated certificates', () => {
    expect(
      getKlioConfigServerSetupErrors(state, {
        Issuer: new Set(['server-sample-client-ca-issuer']),
        Secret: new Set(['server-sample-server-ca']),
      })
    ).toEqual([]);
    expect(getKlioConfigServerSetupErrors(state, { Issuer: new Set(), Secret: null })).toEqual([
      'Server "server-sample" has no generated certificates (missing Issuer "server-sample-client-ca-issuer"): use existing Secrets for TLS.',
    ]);
  });
});

describe('getKlioConfigValidationErrors', () => {
  it('requires identity fields and secrets', () => {
    expect(getKlioConfigValidationErrors(defaultKlioConfigFormState())).toContain(
      'Namespace is required.'
    );
    expect(getKlioConfigValidationErrors(baseState())).toEqual([]);
  });

  it('rejects tier1 and tier2 backups in read-only mode', () => {
    const errors = getKlioConfigValidationErrors({
      ...baseState(),
      mode: 'read-only',
      tier1RetentionLatest: '5',
      tier2EnableBackup: true,
    });
    expect(errors).toContain('Tier 1 is not allowed in read-only mode.');
    expect(errors).toContain('Tier 2 backups are not allowed in read-only mode.');
  });

  it('rejects non-numeric retention values', () => {
    const errors = getKlioConfigValidationErrors({
      ...baseState(),
      tier1RetentionLatest: '-1',
      tier2RetentionLatest: 'soon',
    });
    expect(errors).toContain('Tier 1 retention must be a whole number.');
    expect(errors).toContain('Tier 2 retention must be a whole number.');
  });

  it('rejects invalid recovery windows', () => {
    const errors = getKlioConfigValidationErrors({
      ...baseState(),
      tier1RetentionDays: '1.5',
      tier2RetentionDays: '-2',
    });
    expect(errors).toContain('Tier 1 recovery window must be a whole number of days, at least 1.');
    expect(errors).toContain('Tier 2 recovery window must be a whole number of days, at least 1.');
    expect(getKlioConfigValidationErrors({ ...baseState(), tier1RetentionDays: '0' })).toContain(
      'Tier 1 recovery window must be a whole number of days, at least 1.'
    );
  });

  it('rejects setting both latest and a recovery window', () => {
    expect(
      getKlioConfigValidationErrors({
        ...baseState(),
        tier2RetentionLatest: '3',
        tier2RetentionDays: '14',
      })
    ).toContain(
      'Tier 2 retention can set either the backups to keep or a recovery window, not both.'
    );
  });
});

describe('deriveKlioConfigSummary', () => {
  it('summarizes tier2 flags', () => {
    expect(deriveKlioConfigSummary(baseState()).tier2).toBe('Disabled');
    expect(deriveKlioConfigSummary({ ...baseState(), mode: 'read-only' }).tier2).toBe('Recovery');
  });
});
