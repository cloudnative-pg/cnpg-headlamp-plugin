import { describe, expect, it } from 'vitest';
import {
  buildKlioCertManagerResources,
  buildKlioEncryptionSecrets,
  buildKlioServerManifest,
  DEFAULT_KLIO_IMAGE,
  defaultKlioServerFormState,
  deriveKlioServerSummary,
  findKlioOperandImage,
  getKlioServerValidationErrors,
  resolveKlioImage,
} from './types';

function existingEncryption(secretName: string) {
  return {
    source: 'existing' as const,
    secretName,
    keyPath: 'encryption-key',
    identityPath: 'secret-key',
    keysSaved: false,
  };
}

function baseState() {
  return {
    ...defaultKlioServerFormState(),
    namespace: 'default',
    name: 'server-sample',
    image: 'ghcr.io/cloudnative-pg/klio:v0.0.20',
    tlsMode: 'existing' as const,
    tlsIdentity: {
      secretName: 'server-sample-tls',
      certPath: 'tls.crt',
      keyPath: 'tls.key',
    },
    clientCa: { secretName: 'server-sample-ca', path: 'ca.crt' },
    tier1Encryption: existingEncryption('server-sample-encryption'),
  };
}

describe('buildKlioServerManifest', () => {
  it('builds a standard server with tier1 and no tier2 by default', () => {
    const manifest = buildKlioServerManifest(baseState());
    expect(manifest).toMatchObject({
      apiVersion: 'klio.cnpg.io/v1alpha1',
      kind: 'Server',
      metadata: { name: 'server-sample', namespace: 'default' },
      spec: {
        mode: 'standard',
        tls: {
          clientCa: {
            path: 'ca.crt',
            volume: {
              secret: {
                secretName: 'server-sample-ca',
                items: [{ key: 'ca.crt', path: 'ca.crt' }],
              },
            },
          },
          serverIdentity: {
            certPath: 'tls.crt',
            keyPath: 'tls.key',
            volume: { secret: { secretName: 'server-sample-tls' } },
          },
        },
        tier1: {
          encryption: {
            keyPath: 'encryption-key',
            identityPath: 'secret-key',
            volume: { secret: { secretName: 'server-sample-encryption' } },
          },
        },
      },
    });
    expect(manifest.spec).not.toHaveProperty('tier2');
  });

  it('omits tier1 and forces tier2 for read-only mode', () => {
    const manifest = buildKlioServerManifest({
      ...baseState(),
      mode: 'read-only',
      tier2Encryption: existingEncryption('enc'),
      s3: {
        ...baseState().s3,
        bucketName: 'klio-bucket',
        useCredentials: false,
      },
    });
    expect(manifest.spec).not.toHaveProperty('tier1');
    expect(manifest.spec.tier2.s3).toEqual({ bucketName: 'klio-bucket' });
  });

  it('omits S3 credentials on the IAM-role path', () => {
    const manifest = buildKlioServerManifest({
      ...baseState(),
      tier2Enabled: true,
      tier2Encryption: existingEncryption('enc'),
      s3: {
        ...baseState().s3,
        bucketName: 'klio-bucket',
        endpoint: 'https://rustfs:9000',
        useCredentials: false,
      },
    });
    expect(manifest.spec.tier2.s3).toMatchObject({
      bucketName: 'klio-bucket',
      endpoint: 'https://rustfs:9000',
    });
    expect(manifest.spec.tier2.s3).not.toHaveProperty('accessKeyId');
    expect(manifest.spec.tier2.s3).not.toHaveProperty('secretAccessKey');
  });

  it('includes S3 credentials and custom CA when set', () => {
    const manifest = buildKlioServerManifest({
      ...baseState(),
      tier2Enabled: true,
      tier2Encryption: existingEncryption('enc'),
      s3: {
        bucketName: 'klio-bucket',
        prefix: 'klio',
        endpoint: 'https://rustfs:9000',
        region: 'us-east-1',
        useCredentials: true,
        accessKeyId: { name: 'rustfs-secret', key: 'RUSTFS_ACCESS_KEY' },
        secretAccessKey: { name: 'rustfs-secret', key: 'RUSTFS_SECRET_KEY' },
        useCustomCa: true,
        customCaBundle: { secretName: 'rustfs-tls', path: 'ca.crt' },
      },
    });
    expect(manifest.spec.tier2.s3).toEqual({
      bucketName: 'klio-bucket',
      prefix: 'klio',
      endpoint: 'https://rustfs:9000',
      region: 'us-east-1',
      accessKeyId: { name: 'rustfs-secret', key: 'RUSTFS_ACCESS_KEY' },
      secretAccessKey: { name: 'rustfs-secret', key: 'RUSTFS_SECRET_KEY' },
      customCaBundle: {
        path: 'ca.crt',
        volume: {
          secret: { secretName: 'rustfs-tls', items: [{ key: 'ca.crt', path: 'ca.crt' }] },
        },
      },
    });
  });
});

describe('cert-manager TLS mode', () => {
  const state = { ...baseState(), tlsMode: 'cert-manager' as const };

  it('is the default, with a default image', () => {
    expect(defaultKlioServerFormState()).toMatchObject({
      tlsMode: 'cert-manager',
      image: DEFAULT_KLIO_IMAGE,
    });
  });

  it('points the server at the generated secrets, mounting only the client CA cert', () => {
    expect(buildKlioServerManifest(state).spec.tls).toEqual({
      serverIdentity: {
        certPath: 'tls.crt',
        keyPath: 'tls.key',
        volume: { secret: { secretName: 'server-sample-server-tls' } },
      },
      clientCa: {
        path: 'ca.crt',
        volume: {
          secret: {
            secretName: 'server-sample-client-ca',
            items: [{ key: 'ca.crt', path: 'ca.crt' }],
          },
        },
      },
    });
  });

  it('generates the quickstart CA layout in dependency order', () => {
    const resources = buildKlioCertManagerResources(state) as any[];
    expect(resources.map(r => `${r.kind}/${r.metadata.name}`)).toEqual([
      'Issuer/server-sample-selfsigned',
      'Certificate/server-sample-server-ca',
      'Issuer/server-sample-server-ca-issuer',
      'Certificate/server-sample-server-tls',
      'Certificate/server-sample-client-ca',
      'Issuer/server-sample-client-ca-issuer',
    ]);
    expect(resources.every(r => r.metadata.namespace === 'default')).toBe(true);
    const serverTls = resources[3];
    expect(serverTls.spec).toMatchObject({
      secretName: 'server-sample-server-tls',
      dnsNames: [
        'server-sample',
        'server-sample.default',
        'server-sample.default.svc',
        'server-sample.default.svc.cluster.local',
      ],
      usages: ['server auth'],
      issuerRef: { name: 'server-sample-server-ca-issuer', kind: 'Issuer' },
    });
    expect(resources[4].spec).toMatchObject({ isCA: true, secretName: 'server-sample-client-ca' });
  });

  it('generates nothing and requires secrets in existing mode', () => {
    expect(buildKlioCertManagerResources(baseState())).toEqual([]);
    const errors = getKlioServerValidationErrors({
      ...baseState(),
      tlsIdentity: { secretName: '', certPath: '', keyPath: '' },
    });
    expect(errors).toContain('TLS server identity is required.');
  });

  it('does not require TLS secrets in cert-manager mode', () => {
    expect(
      getKlioServerValidationErrors({
        ...state,
        tlsIdentity: { secretName: '', certPath: '', keyPath: '' },
        clientCa: { secretName: '', path: '' },
      })
    ).toEqual([]);
  });
});

describe('findKlioOperandImage', () => {
  const deployment = (image: string, env: Record<string, string>) => ({
    spec: {
      template: {
        spec: {
          containers: [
            { image, env: Object.entries(env).map(([name, value]) => ({ name, value })) },
          ],
        },
      },
    },
  });

  it('reads SIDECAR_IMAGE from the Klio operator only', () => {
    expect(
      findKlioOperandImage([
        deployment('ghcr.io/cloudnative-pg/plugin-barman-cloud:v0.6.0', {
          SIDECAR_IMAGE: 'ghcr.io/cloudnative-pg/plugin-barman-cloud-sidecar:v0.6.0',
        }),
        deployment('ghcr.io/cloudnative-pg/klio-operator:v0.0.21', {
          SIDECAR_IMAGE: 'ghcr.io/cloudnative-pg/klio:v0.0.21',
        }),
      ])
    ).toBe('ghcr.io/cloudnative-pg/klio:v0.0.21');
  });

  it('prefers RELATED_IMAGE_SIDECAR, like the operator does', () => {
    expect(
      findKlioOperandImage([
        deployment('ghcr.io/cloudnative-pg/klio-operator:v0.0.21', {
          SIDECAR_IMAGE: 'ghcr.io/cloudnative-pg/klio:v0.0.21',
          RELATED_IMAGE_SIDECAR: 'ghcr.io/cloudnative-pg/klio@sha256:abc',
        }),
      ])
    ).toBe('ghcr.io/cloudnative-pg/klio@sha256:abc');
  });

  it('returns undefined without a Klio operator', () => {
    expect(findKlioOperandImage([])).toBeUndefined();
  });
});

describe('resolveKlioImage', () => {
  it('falls back to the default when Deployments cannot be listed or are still loading', () => {
    expect(resolveKlioImage(null)).toEqual({ image: DEFAULT_KLIO_IMAGE, detected: false });
  });

  it('falls back to the default when no Klio operator is found', () => {
    expect(resolveKlioImage([])).toEqual({ image: DEFAULT_KLIO_IMAGE, detected: false });
  });
});

describe('generated encryption keys', () => {
  const keys = { identity: 'AGE-SECRET-KEY-1X', encryptionKey: 'ARMORED', recipient: 'age1x' };
  const generated = (extra = {}) => ({
    ...defaultKlioServerFormState().tier1Encryption,
    generated: keys,
    ...extra,
  });

  it('is the default source', () => {
    expect(defaultKlioServerFormState().tier1Encryption.source).toBe('generate');
  });

  it('creates a Secret per tier and points the server at it', () => {
    const state = {
      ...baseState(),
      tier1Encryption: generated({ keysSaved: true }),
      tier2Enabled: true,
      tier2Encryption: generated({ keysSaved: true }),
    };
    expect(buildKlioServerManifest(state).spec.tier1.encryption).toEqual({
      keyPath: 'encryption-key',
      identityPath: 'identity',
      volume: { secret: { secretName: 'server-sample-tier1-encryption' } },
    });
    expect(buildKlioEncryptionSecrets(state)).toEqual([
      {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: { name: 'server-sample-tier1-encryption', namespace: 'default' },
        type: 'Opaque',
        stringData: { 'encryption-key': 'ARMORED', identity: 'AGE-SECRET-KEY-1X' },
      },
      expect.objectContaining({
        metadata: expect.objectContaining({ name: 'server-sample-tier2-encryption' }),
      }),
    ]);
    const redacted = buildKlioEncryptionSecrets(state, { redact: true }) as any[];
    expect(JSON.stringify(redacted)).not.toContain('AGE-SECRET-KEY');
  });

  it('requires generating and confirming a saved copy', () => {
    expect(
      getKlioServerValidationErrors({
        ...baseState(),
        tier1Encryption: generated({ generated: undefined }),
      })
    ).toContain('Tier 1 encryption keys have not been generated yet.');
    expect(
      getKlioServerValidationErrors({ ...baseState(), tier1Encryption: generated() })
    ).toContain('Confirm you stored a copy of the Tier 1 keys outside the cluster.');
  });

  it('never generates Tier 2 keys for a read-only server', () => {
    const state = {
      ...baseState(),
      mode: 'read-only' as const,
      tier2Encryption: generated({ keysSaved: true }),
    };
    expect(buildKlioEncryptionSecrets(state)).toEqual([]);
    expect(getKlioServerValidationErrors(state)).toContain(
      'Tier 2 encryption key and identity files are required.'
    );
  });
});

describe('getKlioServerValidationErrors', () => {
  it('requires identity fields, image, secrets and tier1 key files', () => {
    expect(getKlioServerValidationErrors(defaultKlioServerFormState())).toContain(
      'Namespace is required.'
    );
    expect(getKlioServerValidationErrors(baseState())).toEqual([]);
  });

  it('requires tier2 key files and bucket when tier2 is enabled', () => {
    const errors = getKlioServerValidationErrors({ ...baseState(), tier2Enabled: true });
    expect(errors).toContain('Tier 2 encryption keys have not been generated yet.');
    expect(errors).toContain('Tier 2 bucket name is required.');
  });
});

describe('deriveKlioServerSummary', () => {
  it('summarizes tiers for a standard server without tier2', () => {
    expect(deriveKlioServerSummary(baseState())).toMatchObject({
      mode: 'standard',
      tier1: 'Local PVC',
      tier2: 'Disabled',
    });
  });
});
