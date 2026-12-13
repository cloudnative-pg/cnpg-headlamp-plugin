import { SecretKeyRef } from '../../../resources/objectStore';
import {
  GENERATED_ENCRYPTION_KEY_PATH,
  GENERATED_IDENTITY_PATH,
  GeneratedKlioKeys,
} from '../../common/klioEncryptionKeys';
import { KlioFileReferenceState, KlioTlsIdentityFormState } from '../../common/klioSecretRefs';

export type KlioServerMode = 'standard' | 'read-only';

/** `cert-manager` generates the CAs and the server certificate (Klio quickstart layout);
 *  `existing` points at Secrets the user already has. */
export type KlioTlsMode = 'cert-manager' | 'existing';

/** Fallback when the installed Klio operator's operand image can't be read (no Deployment
 *  list permission, non-standard install, ...). Bumped by Renovate (see renovate.json): keep
 *  the marker comment directly above and the `'<image>:<tag>'` literal on one line. */
// renovate: datasource=docker
export const DEFAULT_KLIO_IMAGE = 'ghcr.io/cloudnative-pg/klio:v0.0.21';

export type { KlioFileReferenceState, KlioTlsIdentityFormState };

export type KlioTier = 'tier1' | 'tier2';

/** `tier1.encryption` / `tier2.encryption`: the Age-encrypted key + identity file pair,
 *  projected from a single Secret volume — either one the user already has, or one created
 *  from key material generated in the browser. */
export interface KlioEncryptionFormState {
  source: 'existing' | 'generate';
  secretName: string;
  keyPath: string;
  identityPath: string;
  /** Set once the user clicks "Generate"; regenerating replaces it. */
  generated?: GeneratedKlioKeys;
  /** The user confirmed they stored `generated` outside the cluster. */
  keysSaved: boolean;
}

export interface KlioS3FormState {
  bucketName: string;
  prefix: string;
  endpoint: string;
  region: string;
  /** False selects the IAM-role path: credentials are omitted and the AWS SDK uses the pod role. */
  useCredentials: boolean;
  accessKeyId: SecretKeyRef;
  secretAccessKey: SecretKeyRef;
  useCustomCa: boolean;
  customCaBundle: KlioFileReferenceState;
}

export interface KlioServerCreateFormState {
  namespace: string;
  name: string;
  mode: KlioServerMode;
  image: string;
  imagePullPolicy: string;
  tlsMode: KlioTlsMode;
  tlsIdentity: KlioTlsIdentityFormState;
  clientCa: KlioFileReferenceState;
  storageSize: string;
  storageClass?: string;
  accessModes: string[];
  tier1Encryption: KlioEncryptionFormState;
  tier2Enabled: boolean;
  tier2Encryption: KlioEncryptionFormState;
  s3: KlioS3FormState;
}

const emptySecretKeyRef: SecretKeyRef = { name: '', key: '' };
const emptyFileReference: KlioFileReferenceState = { secretName: '', path: '' };
const emptyTlsIdentity: KlioTlsIdentityFormState = { secretName: '', certPath: '', keyPath: '' };
const emptyEncryption: KlioEncryptionFormState = {
  source: 'generate',
  secretName: '',
  keyPath: '',
  identityPath: '',
  keysSaved: false,
};

export function defaultKlioServerFormState(): KlioServerCreateFormState {
  return {
    namespace: '',
    name: '',
    mode: 'standard',
    image: DEFAULT_KLIO_IMAGE,
    imagePullPolicy: 'IfNotPresent',
    tlsMode: 'cert-manager',
    tlsIdentity: { ...emptyTlsIdentity },
    clientCa: { ...emptyFileReference },
    storageSize: '3Gi',
    storageClass: undefined,
    accessModes: ['ReadWriteOnce'],
    tier1Encryption: { ...emptyEncryption },
    tier2Enabled: false,
    tier2Encryption: { ...emptyEncryption },
    s3: {
      bucketName: '',
      prefix: '',
      endpoint: '',
      region: '',
      useCredentials: true,
      accessKeyId: { ...emptySecretKeyRef },
      secretAccessKey: { ...emptySecretKeyRef },
      useCustomCa: false,
      customCaBundle: { ...emptyFileReference },
    },
  };
}

// Projects only the referenced key: a CA Secret issued by cert-manager also carries the CA's
// private key (tls.key), which must never be mounted into the server pod. The volume path of
// a whole-Secret mount is the key name, so key === path keeps the file where it was.
function buildFileReference(state: KlioFileReferenceState) {
  return {
    path: state.path,
    volume: {
      secret: {
        secretName: state.secretName,
        items: [{ key: state.path, path: state.path }],
      },
    },
  };
}

/** Names of the cert-manager objects generated for a server, all derived from its name. */
export function klioCertManagerNames(serverName: string) {
  return {
    selfSignedIssuer: `${serverName}-selfsigned`,
    serverCa: `${serverName}-server-ca`,
    serverCaIssuer: `${serverName}-server-ca-issuer`,
    serverTls: `${serverName}-server-tls`,
    clientCa: `${serverName}-client-ca`,
    clientCaIssuer: `${serverName}-client-ca-issuer`,
  };
}

const CERT_DURATION = '2160h'; // 90d
const CERT_RENEW_BEFORE = '360h'; // 15d

function issuerRef(name: string) {
  return { name, kind: 'Issuer', group: 'cert-manager.io' };
}

/**
 * The cert-manager objects backing a server's mTLS, following the Klio quickstart: a
 * self-signed root bootstraps two separate CAs — one signing the server certificate (trusted
 * by the plugin), one signing client certificates (trusted by the server). The client CA
 * Issuer is left in place so PluginConfigurations can get client certificates from it.
 * Empty in `existing` TLS mode.
 */
export function buildKlioCertManagerResources(state: KlioServerCreateFormState): object[] {
  if (state.tlsMode !== 'cert-manager') {
    return [];
  }
  const names = klioCertManagerNames(state.name);
  const metadata = (name: string) => ({ name, namespace: state.namespace });
  const ca = (name: string) => ({
    apiVersion: 'cert-manager.io/v1',
    kind: 'Certificate',
    metadata: metadata(name),
    spec: {
      commonName: name,
      secretName: name,
      duration: CERT_DURATION,
      renewBefore: CERT_RENEW_BEFORE,
      isCA: true,
      usages: ['cert sign'],
      issuerRef: issuerRef(names.selfSignedIssuer),
    },
  });
  const caIssuer = (name: string, secretName: string) => ({
    apiVersion: 'cert-manager.io/v1',
    kind: 'Issuer',
    metadata: metadata(name),
    spec: { ca: { secretName } },
  });

  // The Service in front of the server is named after the Server itself.
  const service = state.name;
  const namespace = state.namespace;

  return [
    {
      apiVersion: 'cert-manager.io/v1',
      kind: 'Issuer',
      metadata: metadata(names.selfSignedIssuer),
      spec: { selfSigned: {} },
    },
    ca(names.serverCa),
    caIssuer(names.serverCaIssuer, names.serverCa),
    {
      apiVersion: 'cert-manager.io/v1',
      kind: 'Certificate',
      metadata: metadata(names.serverTls),
      spec: {
        secretName: names.serverTls,
        commonName: service,
        dnsNames: [
          service,
          `${service}.${namespace}`,
          `${service}.${namespace}.svc`,
          `${service}.${namespace}.svc.cluster.local`,
        ],
        duration: CERT_DURATION,
        renewBefore: CERT_RENEW_BEFORE,
        isCA: false,
        usages: ['server auth'],
        issuerRef: issuerRef(names.serverCaIssuer),
      },
    },
    ca(names.clientCa),
    caIssuer(names.clientCaIssuer, names.clientCa),
  ];
}

/** The TLS references the Server spec ends up with: generated names in cert-manager mode,
 *  the user's picks otherwise. */
function effectiveTls(state: KlioServerCreateFormState): {
  tlsIdentity: KlioTlsIdentityFormState;
  clientCa: KlioFileReferenceState;
} {
  if (state.tlsMode === 'cert-manager') {
    const names = klioCertManagerNames(state.name);
    return {
      tlsIdentity: { secretName: names.serverTls, certPath: 'tls.crt', keyPath: 'tls.key' },
      clientCa: { secretName: names.clientCa, path: 'ca.crt' },
    };
  }
  return { tlsIdentity: state.tlsIdentity, clientCa: state.clientCa };
}

interface DeploymentLike {
  spec?: {
    template?: {
      spec?: {
        containers?: { image?: string; env?: { name: string; value?: string }[] }[];
      };
    };
  };
}

/**
 * The operand image the installed Klio operator injects as the plugin sidecar — the server
 * should run the same Klio version. Read from the operator's RELATED_IMAGE_SIDECAR (OLM) or
 * SIDECAR_IMAGE (Helm/kustomize) env var, mirroring the operator's own precedence.
 */
/**
 * The image the create form should default to: the installed operator's operand image when it
 * can be read, otherwise DEFAULT_KLIO_IMAGE. `deployments` is `null` while loading and also when
 * the list failed (e.g. 403 without permission to list Deployments) — both fall back.
 */
export function resolveKlioImage(deployments: DeploymentLike[] | null): {
  image: string;
  detected: boolean;
} {
  const detected = deployments ? findKlioOperandImage(deployments) : undefined;
  return detected
    ? { image: detected, detected: true }
    : { image: DEFAULT_KLIO_IMAGE, detected: false };
}

export function findKlioOperandImage(deployments: DeploymentLike[]): string | undefined {
  for (const deployment of deployments) {
    for (const container of deployment.spec?.template?.spec?.containers ?? []) {
      if (!container.image?.includes('klio')) {
        continue;
      }
      const env = new Map((container.env ?? []).map(e => [e.name, e.value]));
      const image = env.get('RELATED_IMAGE_SIDECAR') || env.get('SIDECAR_IMAGE');
      if (image) {
        return image;
      }
    }
  }
  return undefined;
}

function buildTlsIdentity(state: KlioTlsIdentityFormState) {
  return {
    certPath: state.certPath,
    keyPath: state.keyPath,
    volume: { secret: { secretName: state.secretName } },
  };
}

export function generatedEncryptionSecretName(serverName: string, tier: KlioTier): string {
  return `${serverName}-${tier}-encryption`;
}

/**
 * Whether a tier's keys come from the in-browser generator. A read-only server serves another
 * server's Tier 2 data, so it must reuse that server's keys: a fresh pair could never decrypt
 * it, and the generator is not offered there.
 */
export function usesGeneratedKeys(state: KlioServerCreateFormState, tier: KlioTier): boolean {
  if (tier === 'tier2' && state.mode === 'read-only') {
    return false;
  }
  const encryption = tier === 'tier1' ? state.tier1Encryption : state.tier2Encryption;
  return encryption.source === 'generate';
}

function tierActive(state: KlioServerCreateFormState, tier: KlioTier): boolean {
  return tier === 'tier1'
    ? state.mode === 'standard'
    : state.tier2Enabled || state.mode === 'read-only';
}

function buildEncryption(state: KlioServerCreateFormState, tier: KlioTier) {
  if (usesGeneratedKeys(state, tier)) {
    return {
      keyPath: GENERATED_ENCRYPTION_KEY_PATH,
      identityPath: GENERATED_IDENTITY_PATH,
      volume: { secret: { secretName: generatedEncryptionSecretName(state.name, tier) } },
    };
  }
  const encryption = tier === 'tier1' ? state.tier1Encryption : state.tier2Encryption;
  return {
    keyPath: encryption.keyPath,
    identityPath: encryption.identityPath,
    volume: { secret: { secretName: encryption.secretName } },
  };
}

/**
 * Secrets holding generated key material, one per active tier using the generator. With
 * `redact`, the values are replaced by a placeholder — for the YAML preview, so the private
 * key isn't shown again in a second place (the tier tab already shows it, with the download).
 */
export function buildKlioEncryptionSecrets(
  state: KlioServerCreateFormState,
  { redact = false }: { redact?: boolean } = {}
): object[] {
  const secrets: object[] = [];
  for (const tier of ['tier1', 'tier2'] as const) {
    if (!tierActive(state, tier) || !usesGeneratedKeys(state, tier)) {
      continue;
    }
    const generated = (tier === 'tier1' ? state.tier1Encryption : state.tier2Encryption).generated;
    if (!generated) {
      continue;
    }
    const placeholder = `<generated — see the ${tier === 'tier1' ? 'Tier 1' : 'Tier 2'} tab>`;
    secrets.push({
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: {
        name: generatedEncryptionSecretName(state.name, tier),
        namespace: state.namespace,
      },
      type: 'Opaque',
      stringData: {
        [GENERATED_ENCRYPTION_KEY_PATH]: redact ? placeholder : generated.encryptionKey,
        [GENERATED_IDENTITY_PATH]: redact ? placeholder : generated.identity,
      },
    });
  }
  return secrets;
}

function buildS3(state: KlioS3FormState) {
  const s3: Record<string, any> = { bucketName: state.bucketName };
  if (state.prefix) {
    s3.prefix = state.prefix;
  }
  if (state.endpoint) {
    s3.endpoint = state.endpoint;
  }
  if (state.region) {
    s3.region = state.region;
  }
  if (state.useCredentials) {
    s3.accessKeyId = state.accessKeyId;
    s3.secretAccessKey = state.secretAccessKey;
  }
  if (state.useCustomCa) {
    s3.customCaBundle = buildFileReference(state.customCaBundle);
  }
  return s3;
}

// Builds the Server manifest from form state — shared by the YAML preview and the actual
// submit so the two can never drift apart.
export function buildKlioServerManifest(state: KlioServerCreateFormState) {
  const tls = effectiveTls(state);
  const spec: Record<string, any> = {
    image: state.image,
    imagePullPolicy: state.imagePullPolicy,
    mode: state.mode,
    tls: {
      clientCa: buildFileReference(tls.clientCa),
      serverIdentity: buildTlsIdentity(tls.tlsIdentity),
    },
    storage: {
      pvcTemplate: {
        ...(state.accessModes.length > 0 && { accessModes: state.accessModes }),
        ...(state.storageClass && { storageClassName: state.storageClass }),
        resources: { requests: { storage: state.storageSize } },
      },
    },
  };

  // mode is immutable: a read-only server serves Tier 2 only and must not carry tier1.
  if (state.mode === 'standard') {
    spec.tier1 = {
      encryption: buildEncryption(state, 'tier1'),
    };
  }

  if (state.tier2Enabled || state.mode === 'read-only') {
    spec.tier2 = {
      encryption: buildEncryption(state, 'tier2'),
      s3: buildS3(state.s3),
    };
  }

  return {
    apiVersion: 'klio.cnpg.io/v1alpha1',
    kind: 'Server',
    metadata: { name: state.name, namespace: state.namespace },
    spec,
  };
}

export interface KlioServerSummary {
  name: string;
  mode: string;
  image: string;
  tls: string;
  storage: string;
  tier1: string;
  tier2: string;
}

export function deriveKlioServerSummary(state: KlioServerCreateFormState): KlioServerSummary {
  const tier2Active = state.tier2Enabled || state.mode === 'read-only';
  return {
    name: state.name || '-',
    mode: state.mode,
    image: state.image || '-',
    tls: state.tlsMode === 'cert-manager' ? 'Generated (cert-manager)' : 'Existing Secrets',
    storage: state.storageSize || '-',
    tier1: state.mode === 'read-only' ? 'Disabled (read-only)' : 'Local PVC',
    tier2: tier2Active ? state.s3.bucketName || 'S3 (no bucket yet)' : 'Disabled',
  };
}

function isFileReferenceComplete(ref: KlioFileReferenceState): boolean {
  return !!ref.secretName && !!ref.path;
}

function isTlsIdentityComplete(ref: KlioTlsIdentityFormState): boolean {
  return !!ref.secretName && !!ref.certPath && !!ref.keyPath;
}

function encryptionErrors(
  state: KlioServerCreateFormState,
  tier: KlioTier,
  label: string
): string[] {
  const encryption = tier === 'tier1' ? state.tier1Encryption : state.tier2Encryption;
  if (!usesGeneratedKeys(state, tier)) {
    return encryption.secretName && encryption.keyPath && encryption.identityPath
      ? []
      : [`${label} encryption key and identity files are required.`];
  }
  if (!encryption.generated) {
    return [`${label} encryption keys have not been generated yet.`];
  }
  if (!encryption.keysSaved) {
    return [`Confirm you stored a copy of the ${label} keys outside the cluster.`];
  }
  return [];
}

function isSecretKeyRefComplete(ref: SecretKeyRef): boolean {
  return !!ref.name && !!ref.key;
}

export function getKlioServerValidationErrors(state: KlioServerCreateFormState): string[] {
  const errors: string[] = [];
  if (!state.namespace) {
    errors.push('Namespace is required.');
  }
  if (!state.name) {
    errors.push('Name is required.');
  }
  if (!state.image.trim()) {
    errors.push('Image is required.');
  }
  if (state.tlsMode === 'existing') {
    if (!isTlsIdentityComplete(state.tlsIdentity)) {
      errors.push('TLS server identity is required.');
    }
    if (!isFileReferenceComplete(state.clientCa)) {
      errors.push('Client CA is required.');
    }
  }
  if (!state.storageSize) {
    errors.push('Storage size is required.');
  }
  if (tierActive(state, 'tier1')) {
    errors.push(...encryptionErrors(state, 'tier1', 'Tier 1'));
  }
  if (tierActive(state, 'tier2')) {
    errors.push(...encryptionErrors(state, 'tier2', 'Tier 2'));
    if (!state.s3.bucketName.trim()) {
      errors.push('Tier 2 bucket name is required.');
    }
    if (
      state.s3.useCredentials &&
      (!isSecretKeyRefComplete(state.s3.accessKeyId) ||
        !isSecretKeyRefComplete(state.s3.secretAccessKey))
    ) {
      errors.push('Tier 2 access key ID and secret access key are required.');
    }
    if (state.s3.useCustomCa && !isFileReferenceComplete(state.s3.customCaBundle)) {
      errors.push('Tier 2 custom CA bundle is required when enabled.');
    }
  }
  return errors;
}
