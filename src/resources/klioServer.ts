import { KubeObject, KubeObjectInterface } from '@kinvolk/headlamp-plugin/lib/k8s/cluster';

/** A reference to a single key within a Secret, as used by the tier2 S3 config. */
export interface KlioSecretKeyRef {
  name: string;
  key: string;
}

/** A single file (CA bundle, ...) projected from a volume: `tls.clientCa`, `tls.serverCa`,
 *  `s3.customCaBundle`. Flat `path`/`volume` — unlike the pre-rewrite API, there is no
 *  `fileReference` wrapper around these. */
export interface KlioVolumeFileReference {
  path: string;
  volume: Record<string, any>;
  [otherProps: string]: any;
}

/** A TLS cert+key pair projected from a single volume: `tls.serverIdentity` (Server) /
 *  `tls.clientIdentity` (PluginConfiguration). */
export interface KlioTlsIdentity {
  certPath: string;
  keyPath: string;
  volume: Record<string, any>;
  [otherProps: string]: any;
}

/** The Age-encrypted key + identity file pair for one tier, projected from a single volume
 *  (`tier1.encryption` / `tier2.encryption` on Server — PluginConfiguration's tiers have no
 *  encryption, only compression/retention). */
export interface KlioEncryptionReference {
  keyPath: string;
  identityPath: string;
  volume: Record<string, any>;
  [otherProps: string]: any;
}

export interface KlioCompressionPolicy {
  algorithm?: string;
  minSize?: number;
  maxSize?: number;
  [otherProps: string]: any;
}

export interface KlioS3Configuration {
  bucketName: string;
  prefix?: string;
  endpoint?: string;
  region?: string;
  profile?: string;
  accessKeyId?: KlioSecretKeyRef;
  secretAccessKey?: KlioSecretKeyRef;
  sessionToken?: KlioSecretKeyRef;
  customCaBundle?: KlioVolumeFileReference;
  credentialsFile?: KlioVolumeFileReference;
  [otherProps: string]: any;
}

export interface KlioServerTierConfiguration {
  compression?: KlioCompressionPolicy;
  encryption?: KlioEncryptionReference;
  s3?: KlioS3Configuration;
  [otherProps: string]: any;
}

export interface CnpgKlioServer extends KubeObjectInterface {
  spec: {
    image?: string;
    imagePullPolicy?: string;
    imagePullSecrets?: { name: string }[];
    mode?: 'standard' | 'read-only';
    tls?: {
      clientCa?: KlioVolumeFileReference;
      serverIdentity?: KlioTlsIdentity;
      [otherProps: string]: any;
    };
    storage?: {
      pvcTemplate?: {
        accessModes?: string[];
        storageClassName?: string;
        resources?: {
          requests?: Record<string, string>;
        };
        [otherProps: string]: any;
      };
      [otherProps: string]: any;
    };
    tier1?: KlioServerTierConfiguration;
    tier2?: KlioServerTierConfiguration;
    template?: Record<string, any>;
    [otherProps: string]: any;
  };
  status?: Record<string, any>;
}

export class KlioServer extends KubeObject<CnpgKlioServer> {
  static kind = 'Server';
  static apiName = 'servers';
  static apiVersion = 'klio.cnpg.io/v1alpha1';
  static isNamespaced = true;

  // Seeds the "Create" YAML editor with a minimal working example instead of an empty object.
  // The guided form is components/klioservers/create/CreatePage.tsx — this is only a
  // fallback for anything that falls back to a raw-YAML create flow.
  static getBaseObject() {
    return {
      apiVersion: 'klio.cnpg.io/v1alpha1',
      kind: 'Server',
      metadata: {
        name: '',
      },
      spec: {
        image: '',
        imagePullPolicy: 'IfNotPresent',
        mode: 'standard',
        tls: {
          clientCa: {
            path: '',
            volume: { secret: { secretName: '' } },
          },
          serverIdentity: {
            certPath: '',
            keyPath: '',
            volume: { secret: { secretName: '' } },
          },
        },
        storage: {
          pvcTemplate: {
            accessModes: ['ReadWriteOnce'],
            resources: {
              requests: {
                storage: '3Gi',
              },
            },
          },
        },
        tier1: {
          encryption: {
            keyPath: '',
            identityPath: '',
            volume: { secret: { secretName: '' } },
          },
        },
      },
    };
  }

  // See the equivalent comment on Cluster.detailsRoute in cluster.ts — same workaround.
  static get detailsRoute() {
    return '/cnpg/klioservers/:namespace/:name';
  }

  static get listRoute() {
    return '/cnpg/klioservers';
  }

  get spec() {
    return this.jsonData.spec;
  }

  get status() {
    return this.jsonData.status ?? {};
  }

  // See the equivalent comment on Pooler.metadata in pooler.ts — same workaround.
  get metadata() {
    const metadata = { ...super.metadata };
    delete metadata.annotations;
    return metadata;
  }

  get mode(): string {
    return this.spec.mode ?? 'standard';
  }

  get image(): string | undefined {
    return this.spec.image;
  }

  get imagePullPolicy(): string | undefined {
    return this.spec.imagePullPolicy;
  }

  get tlsSecretName(): string | undefined {
    return this.spec.tls?.serverIdentity?.volume?.secret?.secretName;
  }

  get caSecretName(): string | undefined {
    return this.spec.tls?.clientCa?.volume?.secret?.secretName;
  }

  get storageSize(): string | undefined {
    return this.spec.storage?.pvcTemplate?.resources?.requests?.['storage'];
  }

  get storageClassName(): string | undefined {
    return this.spec.storage?.pvcTemplate?.storageClassName;
  }

  get accessModes(): string[] {
    return this.spec.storage?.pvcTemplate?.accessModes ?? [];
  }

  get hasTier1(): boolean {
    return !!this.spec.tier1;
  }

  get hasTier2(): boolean {
    return !!this.spec.tier2;
  }

  get s3BucketName(): string | undefined {
    return this.spec.tier2?.s3?.bucketName;
  }

  get s3Endpoint(): string | undefined {
    return this.spec.tier2?.s3?.endpoint;
  }

  get s3Prefix(): string | undefined {
    return this.spec.tier2?.s3?.prefix;
  }
}
