import type { StorageConfiguration } from '../../../resources/cluster';

export const BARMAN_CLOUD_PLUGIN_NAME = 'barman-cloud.cloudnative-pg.io';
export const KLIO_PLUGIN_NAME = 'klio.cnpg.io';

/** pg_hba entry Klio needs to open a local replication connection and stream WAL to its
 *  server (Klio docs: Plugin Configuration). Unix socket only, peer-authenticated through
 *  CNPG's `local` ident map — it opens nothing over the network. Recovery doesn't need it. */
export const KLIO_PG_HBA_LINE = 'local replication all peer map=local';
export const DEFAULT_RECOVERY_EXTERNAL_CLUSTER_NAME = 'recovery-source';

// The operator rejects a Cluster that sets both imageName and imageCatalogRef, so the form
// treats "how is the PostgreSQL image picked" as one mutually-exclusive choice rather than
// three independent optional fields.
export type ImageSource = 'default' | 'catalog' | 'imageName';
export type CatalogKind = 'ImageCatalog' | 'ClusterImageCatalog';

export type StartOption =
  | 'empty'
  | 'barman-recovery'
  | 'klio-recovery'
  | 'custom-recovery'
  | 'clone-live';
export type BackupKind = 'barman' | 'klio' | 'custom';
export type SyncMethod = 'any' | 'first';
export type SyncDataDurability = 'required' | 'preferred';

export interface KVRow {
  id: string;
  key: string;
  value: string;
}

export interface TablespaceRow {
  id: string;
  name: string;
  storage: StorageConfiguration;
  temporary: boolean;
}

export interface ClusterCreateFormState {
  namespace: string;
  name: string;
  instances: number;
  startOption: StartOption;
  // Barman-guided recovery (ObjectStore + server filed the backup under).
  recoveryObjectStoreName: string;
  recoveryServerName: string;
  // Custom-plugin recovery: free-form external cluster + plugin.
  recoveryExternalClusterName: string;
  recoveryPluginName: string;
  recoveryPluginParams: KVRow[];
  // Klio-plugin recovery: external cluster + a pluginconfigurations.klio.cnpg.io reference.
  recoveryPluginConfigurationRef: string;
  // Clone-from-live-cluster (fork): the Cluster this one is forked from, same namespace. The
  // source's spec is fetched and patched client-side (see buildCloneManifest) rather than
  // modeled as form fields, since round-tripping an arbitrary existing spec through this form's
  // narrower field set would silently drop anything the form doesn't know about.
  cloneSourceNamespace: string;
  cloneSourceName: string;
  cloneAsReplica: boolean;
  cloneSingleInstance: boolean;
  // PostgreSQL image.
  imageSource: ImageSource;
  imageName: string;
  imageCatalogKind: CatalogKind;
  imageCatalogName: string;
  imageCatalogMajor: string;
  // Parameter presets + free-form extras; empties are stripped before submit.
  paramMaxConnections: string;
  paramSharedBuffers: string;
  paramMaxWalSize: string;
  paramCheckpointTimeout: string;
  extraParams: KVRow[];
  // Synchronous replication. Off (or a single instance) omits spec.postgresql.synchronous.
  syncEnabled: boolean;
  syncMethod: SyncMethod;
  syncNumber: string;
  syncDataDurability: SyncDataDurability;
  // Quorum-based failover check (spec.postgresql.synchronous.failoverQuorum). Only meaningful
  // together with synchronous replication, which the operator's webhook enforces.
  syncFailoverQuorum: boolean;
  // Storage.
  storage: StorageConfiguration;
  useWalStorage: boolean;
  walStorage: StorageConfiguration;
  tablespaces: TablespaceRow[];
  // Backup of the new cluster.
  backupEnabled: boolean;
  backupKind: BackupKind;
  backupObjectStoreName: string;
  backupServerName: string;
  volumeSnapshotEnabled: boolean;
  volumeSnapshotClassName: string;
  // Klio-plugin backups: a pluginconfigurations.klio.cnpg.io reference.
  backupPluginConfigurationRef: string;
  backupPluginName: string;
  backupPluginParams: KVRow[];
  backupIsWalArchiver: boolean;
}

export function defaultFormState(): ClusterCreateFormState {
  return {
    namespace: '',
    name: '',
    instances: 3,
    startOption: 'empty',
    recoveryObjectStoreName: '',
    recoveryServerName: '',
    recoveryExternalClusterName: DEFAULT_RECOVERY_EXTERNAL_CLUSTER_NAME,
    recoveryPluginName: '',
    recoveryPluginParams: [],
    recoveryPluginConfigurationRef: '',
    cloneSourceNamespace: '',
    cloneSourceName: '',
    cloneAsReplica: false,
    cloneSingleInstance: false,
    imageSource: 'default',
    imageName: '',
    imageCatalogKind: 'ClusterImageCatalog',
    imageCatalogName: '',
    imageCatalogMajor: '',
    paramMaxConnections: '',
    paramSharedBuffers: '',
    paramMaxWalSize: '',
    paramCheckpointTimeout: '',
    extraParams: [],
    syncEnabled: true,
    syncMethod: 'any',
    syncNumber: '1',
    syncDataDurability: 'required',
    syncFailoverQuorum: true,
    storage: { size: '1Gi' },
    useWalStorage: false,
    walStorage: { size: '1Gi' },
    tablespaces: [],
    backupEnabled: false,
    backupKind: 'barman',
    backupObjectStoreName: '',
    backupServerName: '',
    volumeSnapshotEnabled: false,
    volumeSnapshotClassName: '',
    backupPluginConfigurationRef: '',
    backupPluginName: '',
    backupPluginParams: [],
    backupIsWalArchiver: true,
  };
}

export interface RecoveryLinkOptions {
  namespace?: string;
  objectStore?: string;
  serverName?: string;
}

// Query string for a create-page link that opens on barman-guided recovery, optionally
// pre-filled with the ObjectStore and source server. Read back by initialFormStateFromSearch.
export function recoverySearch(opts: RecoveryLinkOptions = {}): string {
  const params = new URLSearchParams({ start: 'recovery' });
  if (opts.namespace) params.set('namespace', opts.namespace);
  if (opts.objectStore) params.set('objectStore', opts.objectStore);
  if (opts.serverName) params.set('serverName', opts.serverName);
  return `?${params.toString()}`;
}

export interface CloneLinkOptions {
  namespace: string;
  sourceName: string;
}

// Query string for a create-page link that opens on the clone-from-live-cluster start option,
// pre-filled with the origin cluster's coordinates. Read back by initialFormStateFromSearch.
// Linked from the "Fork cluster" action on the Cluster detail page.
export function cloneSearch(opts: CloneLinkOptions): string {
  const params = new URLSearchParams({
    start: 'clone-live',
    namespace: opts.namespace,
    sourceName: opts.sourceName,
  });
  return `?${params.toString()}`;
}

// Builds the create form's initial state from the page's query string. ?start=recovery (linked
// from the list page's "Restore" action and the ObjectStore page's per-server "Recover" action)
// lands directly on the barman-guided recovery start option; the optional namespace, objectStore
// and serverName params pre-fill it. The namespace must be the ObjectStore's own, since the
// ObjectStore picker only lists stores from the selected namespace. ?start=clone-live (linked from
// the Cluster detail page's "Fork cluster" action) lands on the clone-from-live-cluster start
// option, pinned to the source cluster's namespace and name.
export function initialFormStateFromSearch(search: string): ClusterCreateFormState {
  const state = defaultFormState();
  const params = new URLSearchParams(search);
  const start = params.get('start');
  if (start === 'clone-live') {
    const namespace = params.get('namespace') ?? '';
    state.startOption = 'clone-live';
    state.namespace = namespace;
    state.cloneSourceNamespace = namespace;
    state.cloneSourceName = params.get('sourceName') ?? '';
    return state;
  }
  if (start !== 'recovery') {
    return state;
  }
  state.startOption = 'barman-recovery';
  state.namespace = params.get('namespace') ?? '';
  state.recoveryObjectStoreName = params.get('objectStore') ?? '';
  state.recoveryServerName = params.get('serverName') ?? '';
  return state;
}

// Whether a selected ObjectStore no longer exists among the stores listed for the selected
// namespace (e.g. after switching namespace, or a Recover link to a since-deleted store) and so
// should be cleared. While the list is still loading (null) nothing is stale yet.
export function isStaleObjectStoreSelection(
  selected: string,
  storeNames: string[] | null | undefined
): boolean {
  return !!storeNames && !!selected && !storeNames.includes(selected);
}

// 1 / 2 / 3 shortcut cards vs. an arbitrary count edited in the HA tab.
export type InstanceCardSelection = '1' | '2' | '3' | 'custom';

// What each instance card means, shown under the cards once one is selected. The trade-offs are
// spelled out here rather than in the short card captions, which have to stay scannable.
export function instanceCardDescription(
  selection: InstanceCardSelection,
  state: ClusterCreateFormState
): string {
  switch (selection) {
    case '1':
      return 'No standby. If the pod or node fails, the database is down until it is recreated; if the volume is lost, so is the data. Use for development and testing.';
    case '2':
      return 'One standby keeps a copy of your data. While it is unavailable (upgrade, node drain, crash), writes continue, but they can be lost if the primary also fails. To avoid this, use 3 instances, or set data durability to "required" in the HA tab (writes then pause while the standby is down).';
    case '3':
      return 'Two standbys. Each write is confirmed by at least one before it succeeds, so a failover loses no committed data, and writes continue with one standby down. The failover quorum holds back an automatic failover when it cannot prove that the new primary has every committed write. Recommended for production.';
    default:
      return `${Math.max(
        1,
        Math.floor(state.instances) || 1
      )} instances. Check synchronous replication in the HA tab: it determines whether a failover can lose data.`;
  }
}

/**
 * The "2 instances" preset: a primary and one standby, synchronous replication `ANY 1` with
 * "preferred" durability (writes keep flowing if the standby is down) and the failover quorum
 * check, which is what makes promoting the lone standby safe despite "preferred".
 */
export const TWO_INSTANCE_PRESET: Partial<ClusterCreateFormState> = {
  instances: 2,
  syncEnabled: true,
  syncMethod: 'any',
  syncNumber: '1',
  syncDataDurability: 'preferred',
  syncFailoverQuorum: true,
};

/**
 * The "3 instances" preset: a primary and two standbys, synchronous replication `ANY 1` with
 * "required" durability and the failover quorum check.
 */
export const THREE_INSTANCE_PRESET: Partial<ClusterCreateFormState> = {
  instances: 3,
  syncEnabled: true,
  syncMethod: 'any',
  syncNumber: '1',
  syncDataDurability: 'required',
  syncFailoverQuorum: true,
};

function matchesPreset(
  state: ClusterCreateFormState,
  preset: Partial<ClusterCreateFormState>
): boolean {
  return (Object.keys(preset) as (keyof ClusterCreateFormState)[]).every(
    key => state[key] === preset[key]
  );
}

// The 2 and 3 instance cards are selected only while the state matches their preset exactly; once
// the HA tab tweaks it, it reads as "custom" so a card never claims a configuration it doesn't have.
export function instanceCardSelection(state: ClusterCreateFormState): InstanceCardSelection {
  if (state.instances === 1) {
    return '1';
  }
  if (matchesPreset(state, TWO_INSTANCE_PRESET)) {
    return '2';
  }
  if (matchesPreset(state, THREE_INSTANCE_PRESET)) {
    return '3';
  }
  return 'custom';
}

// Merges parameter presets + extra KV rows, stripping empties. Pure for testability.
export function collectParameters(state: ClusterCreateFormState): Record<string, string> {
  const params: Record<string, string> = {};
  const presets: [string, string][] = [
    ['max_connections', state.paramMaxConnections.trim()],
    ['shared_buffers', state.paramSharedBuffers.trim()],
    ['max_wal_size', state.paramMaxWalSize.trim()],
    ['checkpoint_timeout', state.paramCheckpointTimeout.trim()],
  ];
  for (const [key, value] of presets) {
    if (value) {
      params[key] = value;
    }
  }
  for (const row of state.extraParams) {
    const key = row.key.trim();
    if (key) {
      params[key] = row.value;
    }
  }
  return params;
}

function collectPluginParams(rows: KVRow[]): Record<string, string> {
  const params: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key) {
      params[key] = row.value;
    }
  }
  return params;
}

function usesKlioBackup(state: ClusterCreateFormState): boolean {
  return state.backupEnabled && state.backupKind === 'klio';
}

/** What the cluster form needs to know about a Klio PluginConfiguration. */
export interface KlioConfigChoice {
  name: string;
  /** The identity backups are stored under on the Klio server (spec.clusterName). */
  clusterName: string;
  /** Other Clusters already using this config for backups. */
  usedForBackupBy: string[];
}

/** The config to pre-select for a new cluster: the only one whose clusterName is the
 *  cluster's own name and that no other Cluster uses yet. */
export function suggestKlioConfig(
  clusterName: string,
  choices: KlioConfigChoice[]
): string | undefined {
  const matches = choices.filter(
    c => c.clusterName === clusterName && c.usedForBackupBy.length === 0
  );
  return matches.length === 1 ? matches[0].name : undefined;
}

/**
 * Klio identifies a cluster's backups by the config's clusterName alone, so two Clusters
 * backing up through the same PluginConfiguration would stream under one identity: Klio
 * rejects the second with a system-ID mismatch.
 */
export function getKlioBackupConfigErrors(
  state: ClusterCreateFormState,
  choices: KlioConfigChoice[]
): string[] {
  if (!usesKlioBackup(state) || !state.backupPluginConfigurationRef) {
    return [];
  }
  const choice = choices.find(c => c.name === state.backupPluginConfigurationRef);
  const others = (choice?.usedForBackupBy ?? []).filter(name => name !== state.name);
  return others.length === 0
    ? []
    : [
        `Plugin configuration "${choice!.name}" is already used for backups by Cluster ${others
          .map(n => `"${n}"`)
          .join(', ')}: each cluster needs its own.`,
      ];
}

// Builds the Cluster manifest from form state — the single source for the YAML preview,
// dry-run validation and the actual submit so the three can never drift apart.
export function buildClusterManifest(state: ClusterCreateFormState) {
  const instances = Math.max(1, Math.floor(state.instances) || 1);

  const spec: Record<string, any> = {
    instances,
    storage: { ...state.storage },
  };

  const postgresql: Record<string, any> = {};
  if (state.syncEnabled && instances > 1) {
    postgresql.synchronous = {
      method: state.syncMethod,
      number: Number(state.syncNumber) || 1,
      dataDurability: state.syncDataDurability,
      ...(state.syncFailoverQuorum && { failoverQuorum: true }),
    };
  }
  const parameters = collectParameters(state);
  if (Object.keys(parameters).length > 0) {
    postgresql.parameters = parameters;
  }
  if (usesKlioBackup(state)) {
    postgresql.pg_hba = [KLIO_PG_HBA_LINE];
  }
  if (Object.keys(postgresql).length > 0) {
    spec.postgresql = postgresql;
  }

  if (state.imageSource === 'imageName' && state.imageName.trim()) {
    spec.imageName = state.imageName.trim();
  } else if (state.imageSource === 'catalog' && state.imageCatalogName && state.imageCatalogMajor) {
    spec.imageCatalogRef = {
      apiGroup: 'postgresql.cnpg.io',
      kind: state.imageCatalogKind,
      name: state.imageCatalogName,
      major: Number(state.imageCatalogMajor),
    };
  }

  if (state.useWalStorage) {
    spec.walStorage = { ...state.walStorage };
  }

  if (state.tablespaces.length > 0) {
    spec.tablespaces = state.tablespaces.map(t => ({
      name: t.name,
      storage: { ...t.storage },
      ...(t.temporary && { temporary: true }),
    }));
  }

  if (state.backupEnabled) {
    if (state.backupKind === 'barman' && state.backupObjectStoreName) {
      spec.plugins = [
        {
          name: BARMAN_CLOUD_PLUGIN_NAME,
          isWALArchiver: true,
          parameters: {
            barmanObjectName: state.backupObjectStoreName,
            ...(state.backupServerName.trim() && {
              serverName: state.backupServerName.trim(),
            }),
          },
        },
      ];
      if (state.volumeSnapshotEnabled && state.volumeSnapshotClassName) {
        spec.backup = {
          volumeSnapshot: { className: state.volumeSnapshotClassName },
        };
      }
    } else if (state.backupKind === 'klio' && state.backupPluginConfigurationRef) {
      // Klio streams WAL directly to the server — never set isWALArchiver for it.
      spec.plugins = [
        {
          name: KLIO_PLUGIN_NAME,
          parameters: {
            pluginConfigurationRef: state.backupPluginConfigurationRef,
          },
        },
      ];
    } else if (state.backupKind === 'custom' && state.backupPluginName.trim()) {
      spec.plugins = [
        {
          name: state.backupPluginName.trim(),
          ...(state.backupIsWalArchiver && { isWALArchiver: true }),
          ...(Object.keys(collectPluginParams(state.backupPluginParams)).length > 0 && {
            parameters: collectPluginParams(state.backupPluginParams),
          }),
        },
      ];
    }
  }

  if (state.startOption === 'barman-recovery') {
    spec.bootstrap = { recovery: { source: DEFAULT_RECOVERY_EXTERNAL_CLUSTER_NAME } };
    spec.externalClusters = [
      {
        name: DEFAULT_RECOVERY_EXTERNAL_CLUSTER_NAME,
        plugin: {
          name: BARMAN_CLOUD_PLUGIN_NAME,
          parameters: {
            barmanObjectName: state.recoveryObjectStoreName,
            serverName: state.recoveryServerName,
          },
        },
      },
    ];
  } else if (state.startOption === 'klio-recovery') {
    const externalName =
      state.recoveryExternalClusterName.trim() || DEFAULT_RECOVERY_EXTERNAL_CLUSTER_NAME;
    spec.bootstrap = { recovery: { source: externalName } };
    spec.externalClusters = [
      {
        name: externalName,
        plugin: {
          name: KLIO_PLUGIN_NAME,
          parameters: {
            pluginConfigurationRef: state.recoveryPluginConfigurationRef,
          },
        },
      },
    ];
  } else if (state.startOption === 'custom-recovery') {
    const externalName =
      state.recoveryExternalClusterName.trim() || DEFAULT_RECOVERY_EXTERNAL_CLUSTER_NAME;
    spec.bootstrap = { recovery: { source: externalName } };
    spec.externalClusters = [
      {
        name: externalName,
        plugin: {
          name: state.recoveryPluginName.trim(),
          ...(Object.keys(collectPluginParams(state.recoveryPluginParams)).length > 0 && {
            parameters: collectPluginParams(state.recoveryPluginParams),
          }),
        },
      },
    ];
  }

  return {
    apiVersion: 'postgresql.cnpg.io/v1',
    kind: 'Cluster',
    metadata: { name: state.name, namespace: state.namespace },
    spec,
  };
}

// spec keys dropped from the source cluster's spec before patching it for the fork: bootstrap
// and externalClusters are replaced outright below; replica, certificates and superuserSecret
// name the *source's own* upstream relationship and per-cluster secrets, so carrying them over
// would point the new cluster at the wrong CN/secrets instead of letting it generate its own.
const CLONE_SPEC_KEYS_DROPPED = [
  'bootstrap',
  'externalClusters',
  'replica',
  'certificates',
  'superuserSecret',
];

/**
 * Removes from a fork's spec the plugins and the in-tree object store. The plugin can't know
 * which plugins are backup plugins (and a fork sharing the source's archive could break a
 * restore of the source), so none is copied and the fork page says so.
 */
function stripCloneConfig(spec: Record<string, any>) {
  delete spec.plugins;

  // The deprecated in-tree integration. retentionPolicy only applies to it. Volume snapshots
  // belong to each cluster, so they stay.
  if (spec.backup?.barmanObjectStore) {
    delete spec.backup.barmanObjectStore;
    delete spec.backup.retentionPolicy;
    if (Object.keys(spec.backup).length === 0) {
      delete spec.backup;
    }
  }
}

// The external cluster entry added to a forked cluster's spec, pointing at the source cluster's
// primary via its -rw service. CNPG's streaming_replica user authenticates over mTLS, not a
// password, so this references the source's own replication client-cert and CA secrets by name
// rather than a user/password pair — all three already exist in the shared namespace. Shape
// mirrors cloudnative-pg's own cluster-replica-tls.yaml sample: host/user/sslmode/dbname nest
// under connectionParameters (the operator rejects an externalCluster entry that sets them at
// the top level — one of connectionParameters, plugin or barmanObjectStore is required there).
export function buildCloneExternalCluster(sourceNamespace: string, sourceName: string) {
  return {
    name: sourceName,
    connectionParameters: {
      host: `${sourceName}-rw.${sourceNamespace}.svc`,
      user: 'streaming_replica',
      sslmode: 'verify-full',
      dbname: 'postgres',
    },
    sslKey: { name: `${sourceName}-replication`, key: 'tls.key' },
    sslCert: { name: `${sourceName}-replication`, key: 'tls.crt' },
    sslRootCert: { name: `${sourceName}-ca`, key: 'ca.crt' },
  };
}

// Builds a forked Cluster manifest by patching the *actual* source spec rather than projecting
// it through ClusterCreateFormState: the guided form only models a curated subset of the spec,
// so round-tripping an arbitrary existing cluster through it would silently drop any field the
// form doesn't know about (affinity, resources, probes, monitoring, ...). sourceSpec is the
// fetched source Cluster's spec.
export function buildCloneManifest(sourceSpec: Record<string, any>, state: ClusterCreateFormState) {
  const spec: Record<string, any> = JSON.parse(JSON.stringify(sourceSpec ?? {}));
  for (const key of CLONE_SPEC_KEYS_DROPPED) {
    delete spec[key];
  }
  stripCloneConfig(spec);

  const sourceName = state.cloneSourceName.trim();
  spec.bootstrap = { pg_basebackup: { source: sourceName } };
  spec.externalClusters = [buildCloneExternalCluster(state.cloneSourceNamespace, sourceName)];
  if (state.cloneSingleInstance) {
    spec.instances = 1;
    delete spec.minSyncReplicas;
    delete spec.maxSyncReplicas;
    if (spec.postgresql) {
      delete spec.postgresql.synchronous;
    }
  }
  if (state.cloneAsReplica) {
    // Matches cloudnative-pg's cluster-replica-tls.yaml sample: `self` is left unset (defaults
    // to this cluster's own name), so naming the source as `primary` is what makes this cluster
    // a replica of it rather than a symmetric peer.
    spec.replica = { primary: sourceName, source: sourceName };
  }

  return {
    apiVersion: 'postgresql.cnpg.io/v1',
    kind: 'Cluster',
    metadata: { name: state.name, namespace: state.cloneSourceNamespace },
    spec,
  };
}

export interface ClusterSummary {
  name: string;
  image: string;
  instances: string;
  replication: string;
  storage: string;
  backup: string;
  start: string;
  parameters: string;
}

// Human-readable one-liners for the summary rail. Pure for testability.
export function deriveSummary(state: ClusterCreateFormState): ClusterSummary {
  const name = state.name || '—';

  let image = 'default';
  if (state.imageSource === 'imageName') {
    image = state.imageName.trim() || 'custom (unset)';
  } else if (state.imageSource === 'catalog') {
    image = state.imageCatalogName
      ? `${state.imageCatalogName}:${state.imageCatalogMajor || '?'}`
      : 'catalog (unset)';
  }

  const syncOn = state.syncEnabled && state.instances > 1;
  const replication = syncOn
    ? `sync (${state.syncMethod},${Number(state.syncNumber) || 1})${
        state.syncFailoverQuorum ? ' + quorum' : ''
      }`
    : 'async';

  const storage =
    (state.storage.size || '?') +
    (state.useWalStorage ? ' + WAL' : '') +
    (state.tablespaces.length > 0 ? ` + ${state.tablespaces.length} tbls` : '');

  let backup = 'Disabled';
  if (state.backupEnabled) {
    backup =
      state.backupKind === 'barman'
        ? `Enabled (barman${state.volumeSnapshotEnabled ? ' + snapshots' : ''})`
        : state.backupKind === 'klio'
        ? `Enabled (klio${
            state.backupPluginConfigurationRef ? `: ${state.backupPluginConfigurationRef}` : ''
          })`
        : `Enabled (custom${
            state.backupPluginName.trim() ? `: ${state.backupPluginName.trim()}` : ''
          })`;
  }

  const start =
    state.startOption === 'empty'
      ? 'empty'
      : state.startOption === 'barman-recovery'
      ? 'recovery via barman'
      : state.startOption === 'klio-recovery'
      ? 'recovery via klio'
      : state.startOption === 'custom-recovery'
      ? 'recovery via custom plugin'
      : state.cloneAsReplica
      ? `replica of ${state.cloneSourceName || '?'}`
      : `fork of ${state.cloneSourceName || '?'}`;

  const params = collectParameters(state);
  const parameters =
    Object.keys(params).length === 0
      ? 'defaults'
      : Object.entries(params)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ');

  return {
    name,
    image,
    instances: String(Math.max(1, Math.floor(state.instances) || 1)),
    replication,
    storage,
    backup,
    start,
    parameters,
  };
}

// Form-required checks that gate Create. Warnings (instances==2, async with >1, empty
// parameters) are surfaced separately and never block.
export function getValidationErrors(state: ClusterCreateFormState): string[] {
  const errors: string[] = [];
  if (!state.namespace) {
    errors.push('Namespace is required.');
  }
  if (!state.name) {
    errors.push('Name is required.');
  }
  if (!(state.instances >= 1)) {
    errors.push('Instances must be at least 1.');
  }
  if (state.imageSource === 'imageName' && !state.imageName.trim()) {
    errors.push('Image name is required when using a custom image.');
  }
  if (state.imageSource === 'catalog' && (!state.imageCatalogName || !state.imageCatalogMajor)) {
    errors.push('Catalog and major version are required when using an ImageCatalog.');
  }
  if (!state.storage.size) {
    errors.push('PGData storage size is required.');
  }
  if (state.useWalStorage && !state.walStorage.size) {
    errors.push('WAL storage size is required when separate WAL storage is enabled.');
  }
  for (const t of state.tablespaces) {
    if (!t.name || !t.storage.size) {
      errors.push('Each tablespace needs a name and a size.');
      break;
    }
  }
  if (state.startOption === 'barman-recovery') {
    if (!state.recoveryObjectStoreName || !state.recoveryServerName.trim()) {
      errors.push('Recovery ObjectStore and source server are required for Barman recovery.');
    }
  }
  if (state.startOption === 'klio-recovery') {
    if (!state.recoveryExternalClusterName.trim() || !state.recoveryPluginConfigurationRef) {
      errors.push('External cluster name and plugin configuration are required for Klio recovery.');
    }
  }
  if (state.startOption === 'custom-recovery') {
    if (!state.recoveryExternalClusterName.trim() || !state.recoveryPluginName.trim()) {
      errors.push('External cluster name and plugin name are required for custom recovery.');
    }
  }
  if (state.startOption === 'clone-live' && !state.cloneSourceName.trim()) {
    errors.push('Clone source cluster is required.');
  }
  if (state.backupEnabled && state.backupKind === 'barman' && !state.backupObjectStoreName) {
    errors.push('Backup ObjectStore is required when Barman backups are enabled.');
  }
  if (state.backupEnabled && state.backupKind === 'klio' && !state.backupPluginConfigurationRef) {
    errors.push('Plugin configuration is required when Klio backups are enabled.');
  }
  if (state.backupEnabled && state.backupKind === 'custom' && !state.backupPluginName.trim()) {
    errors.push('Plugin name is required when custom backups are enabled.');
  }
  if (state.backupEnabled && state.volumeSnapshotEnabled && !state.volumeSnapshotClassName) {
    errors.push('Volume snapshot class is required when volume snapshots are enabled.');
  }
  return errors;
}

export function getValidationWarnings(state: ClusterCreateFormState): string[] {
  const warnings: string[] = [];
  if (state.instances === 2 && !matchesPreset(state, TWO_INSTANCE_PRESET)) {
    warnings.push(
      'With 2 instances, if the primary goes down there is no synchronous replica available until the second instance catches up. Consider 1 (no HA) or 3+ (HA) instead.'
    );
  }
  if (state.instances > 1 && !state.syncEnabled) {
    warnings.push(
      'Asynchronous only — faster writes, but risk of data loss on failover. No sync standby.'
    );
  }
  if (Object.keys(collectParameters(state)).length === 0) {
    warnings.push('No PostgreSQL parameters set — operator defaults will apply.');
  }
  return warnings;
}

export type DryRunState =
  | { status: 'idle' }
  | { status: 'validating' }
  | { status: 'passed' }
  | { status: 'failed'; errors: string[] };

// Server-side dry-run, on demand only — never auto-run (it can be slow). The post
// function is injected by the caller (Cluster.apiEndpoint.post in the page) so this
// module stays free of Headlamp runtime imports and stays testable without a cluster.
export async function validateDryRun(
  manifest: object,
  post: (body: object, queryParams?: Record<string, string>) => Promise<unknown>
): Promise<DryRunState> {
  try {
    await post(manifest, { dryRun: 'All' });
    return { status: 'passed' };
  } catch (err) {
    return { status: 'failed', errors: [err instanceof Error ? err.message : String(err)] };
  }
}
