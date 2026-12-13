import { K8s, Router } from '@kinvolk/headlamp-plugin/lib';
import { SectionBox } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormLabel from '@mui/material/FormLabel';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Select from '@mui/material/Select';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import { useHistory } from 'react-router-dom';
import { Certificate, Issuer } from '../../../resources/certManager';
import { KlioServer } from '../../../resources/klioServer';
import { SecretKeyRef } from '../../../resources/objectStore';
import { DryRunState, validateDryRun } from '../../clusters/create/types';
import { AuthDisabledButton } from '../../common/AuthDisabledButton';
import { ImmutableNote } from '../../common/ImmutableNote';
import { KlioExperimentalBanner } from '../../common/klio';
import { FileReferenceFields, TlsIdentityFields } from '../../common/KlioSecretFileFields';
import {
  createAllOrNothing,
  findNameConflicts,
  PlannedCreate,
  PlannedResource,
} from '../../common/plannedResources';
import { RequiredLabel } from '../../common/RequiredLabel';
import { SecretKeySelector } from '../../common/SecretKeySelector';
import { StorageSizeClassFields } from '../../common/StorageSizeClassFields';
import { useCertManagerCrdInstalled, useExistingNames } from '../../common/useExistingNames';
import { YamlPreview } from '../../common/YamlPreview';
import { EncryptionFields } from './EncryptionFields';
import {
  buildKlioCertManagerResources,
  buildKlioEncryptionSecrets,
  buildKlioServerManifest,
  DEFAULT_KLIO_IMAGE,
  defaultKlioServerFormState,
  deriveKlioServerSummary,
  generatedEncryptionSecretName,
  getKlioServerValidationErrors,
  klioCertManagerNames,
  KlioServerCreateFormState,
  KlioServerMode,
  KlioTlsMode,
  resolveKlioImage,
} from './types';

const { createRouteURL } = Router;

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

type CreateTab = 'general' | 'tlsauth' | 'tier1' | 'tier2' | 'storage' | 'yaml';

type UpdateFn = (patch: Partial<KlioServerCreateFormState>) => void;

const ACCESS_MODE_OPTIONS = ['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany'];

interface TabProps {
  state: KlioServerCreateFormState;
  update: UpdateFn;
  /** Operand image of the installed Klio operator, when it could be read. */
  detectedImage?: string;
  /** `null` while the CRD list is loading. */
  certManagerInstalled: boolean | null;
}

// The Klio operator is a kubebuilder project: its Deployment carries this label under both
// the Helm chart and the kustomize install.
const KLIO_OPERATOR_LABEL = 'control-plane=controller-manager';

/** The operand image of the installed Klio operator, or `undefined` when it can't be read —
 *  including when the user may not list Deployments, so the form keeps DEFAULT_KLIO_IMAGE. */
function useDetectedKlioImage(): string | undefined {
  const [deployments, error] = K8s.ResourceClasses.Deployment.useList({
    labelSelector: KLIO_OPERATOR_LABEL,
  });
  return useMemo(() => {
    const resolved = resolveKlioImage(error ? null : deployments?.map(d => d.jsonData) ?? null);
    return resolved.detected ? resolved.image : undefined;
  }, [deployments, error]);
}

function GeneralTab({ state, update, detectedImage }: TabProps) {
  const [namespaces] = K8s.ResourceClasses.Namespace.useList();
  const nameInvalid = !!state.name && !NAME_PATTERN.test(state.name);

  return (
    <>
      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Server identity">
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
          <TextField
            fullWidth
            margin="normal"
            label={<RequiredLabel label="Name" required />}
            value={state.name}
            onChange={e => update({ name: e.target.value })}
            error={nameInvalid}
            helperText="Lowercase letters, numbers and hyphens only."
            sx={{ flex: 1, minWidth: 200 }}
          />
          <FormControl fullWidth margin="normal" sx={{ flex: 1, minWidth: 200 }}>
            <InputLabel id="create-klioserver-namespace-label">
              <RequiredLabel label="Namespace" required />
            </InputLabel>
            <Select
              labelId="create-klioserver-namespace-label"
              label={<RequiredLabel label="Namespace" required />}
              value={state.namespace}
              onChange={e =>
                update({
                  namespace: e.target.value,
                  tlsIdentity: { secretName: '', certPath: '', keyPath: '' },
                  clientCa: { secretName: '', path: '' },
                })
              }
            >
              {(namespaces ?? []).map(ns => (
                <MenuItem key={ns.getName()} value={ns.getName()}>
                  {ns.getName()}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
      </SectionBox>

      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Mode">
        <FormControl fullWidth margin="normal">
          <InputLabel id="create-klioserver-mode-label">
            <RequiredLabel label="Mode" required />
          </InputLabel>
          <Select
            labelId="create-klioserver-mode-label"
            label={<RequiredLabel label="Mode" required />}
            value={state.mode}
            onChange={e => update({ mode: e.target.value as KlioServerMode })}
          >
            <MenuItem value="standard">Standard — accept backups and WAL, optional Tier 2</MenuItem>
            <MenuItem value="read-only">Read-only — serve Tier 2 only, no writes</MenuItem>
          </Select>
        </FormControl>
        <Typography variant="body2" color="text.secondary">
          <ImmutableNote /> A read-only server requires Tier 2 and no Tier 1.
        </Typography>
      </SectionBox>

      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Image">
        <TextField
          fullWidth
          margin="normal"
          label={<RequiredLabel label="Image" required />}
          placeholder={detectedImage ?? DEFAULT_KLIO_IMAGE}
          value={state.image}
          onChange={e => update({ image: e.target.value })}
          helperText={
            detectedImage
              ? 'Defaults to the image the installed Klio operator uses for its sidecar.'
              : 'Defaults to the Klio release this plugin is tested against.'
          }
        />
        <FormControl fullWidth margin="normal">
          <InputLabel id="create-klioserver-imagepullpolicy-label">Image Pull Policy</InputLabel>
          <Select
            labelId="create-klioserver-imagepullpolicy-label"
            label="Image Pull Policy"
            value={state.imagePullPolicy}
            onChange={e => update({ imagePullPolicy: e.target.value })}
          >
            <MenuItem value="IfNotPresent">IfNotPresent</MenuItem>
            <MenuItem value="Always">Always</MenuItem>
            <MenuItem value="Never">Never</MenuItem>
          </Select>
        </FormControl>
      </SectionBox>
    </>
  );
}

function GeneratedTlsDetails({ state }: { state: KlioServerCreateFormState }) {
  const names = klioCertManagerNames(state.name || '<name>');
  const rows: [string, string][] = [
    ['Server certificate', `Secret ${names.serverTls}, signed by ${names.serverCa}`],
    ['Client CA', `Secret ${names.clientCa} (only ca.crt is mounted)`],
    ['Client certificates', `Issue them from Issuer ${names.clientCaIssuer}`],
  ];
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2, mt: 2 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Creates a self-signed root, a server CA and a client CA, plus the server certificate (valid
        for the <code>{state.name || '<name>'}</code> Service, 90 days, renewed 15 days before
        expiry) — the layout of the Klio quickstart. Creation is refused if any of these names is
        already taken in the namespace.
      </Typography>
      <Box
        component="dl"
        sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', rowGap: 0.5, columnGap: 2, m: 0 }}
      >
        {rows.map(([term, value]) => (
          <Box key={term} sx={{ display: 'contents' }}>
            <Typography component="dt" variant="body2" color="text.secondary">
              {term}
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0, wordBreak: 'break-word' }}>
              {value}
            </Typography>
          </Box>
        ))}
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        For production, prefer certificates from your organization&apos;s CA.
      </Typography>
    </Box>
  );
}

function TlsAuthTab({ state, update, certManagerInstalled }: TabProps) {
  return (
    <SectionBox headerProps={{ headerStyle: 'normal' }} title="TLS & Authentication">
      <Typography variant="body2" color="text.secondary">
        mTLS between clients and the server: the server presents its identity, and validates clients
        against the client CA bundle.
      </Typography>
      <FormControl margin="normal">
        <FormLabel id="create-klioserver-tlsmode-label">Certificates</FormLabel>
        <RadioGroup
          aria-labelledby="create-klioserver-tlsmode-label"
          value={state.tlsMode}
          onChange={e => update({ tlsMode: e.target.value as KlioTlsMode })}
        >
          <FormControlLabel
            value="cert-manager"
            control={<Radio />}
            label="Generate with cert-manager (recommended to get started)"
          />
          <FormControlLabel value="existing" control={<Radio />} label="Use existing Secrets" />
        </RadioGroup>
      </FormControl>
      {state.tlsMode === 'cert-manager' ? (
        certManagerInstalled === false ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => update({ tlsMode: 'existing' })}>
                Use existing Secrets
              </Button>
            }
          >
            cert-manager is not installed on this cluster.
          </Alert>
        ) : (
          <GeneratedTlsDetails state={state} />
        )
      ) : (
        <ExistingTlsFields state={state} update={update} />
      )}
    </SectionBox>
  );
}

function ExistingTlsFields({ state, update }: Pick<TabProps, 'state' | 'update'>) {
  return (
    <>
      <TlsIdentityFields
        namespace={state.namespace}
        label="Server identity"
        value={state.tlsIdentity}
        onChange={tlsIdentity => update({ tlsIdentity })}
        idPrefix="create-klioserver-tls"
      />
      <FileReferenceFields
        namespace={state.namespace}
        label="Client CA"
        value={state.clientCa}
        onChange={clientCa => update({ clientCa })}
        idPrefix="create-klioserver-ca"
      />
    </>
  );
}

function Tier1Tab({ state, update }: TabProps) {
  if (state.mode === 'read-only') {
    return (
      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Tier 1 encryption">
        <Alert severity="info">
          Read-only servers have no Tier 1 — key files are configured under Tier 2 instead.
        </Alert>
      </SectionBox>
    );
  }

  return (
    <SectionBox headerProps={{ headerStyle: 'normal' }} title="Tier 1 encryption">
      <Typography variant="body2" color="text.secondary">
        Age-encrypted encryption key plus the identity file that decrypts it, both read from the
        same Secret.
      </Typography>
      <EncryptionFields
        namespace={state.namespace}
        label="Encryption"
        value={state.tier1Encryption}
        onChange={tier1Encryption => update({ tier1Encryption })}
        idPrefix="create-klioserver-tier1-encryption"
        allowGenerate
        generatedSecretName={generatedEncryptionSecretName(state.name || '<name>', 'tier1')}
        filePrefix={`${state.name || 'klio'}-tier1`}
      />
    </SectionBox>
  );
}

function Tier2Tab({ state, update }: TabProps) {
  const readOnly = state.mode === 'read-only';
  const enabled = readOnly || state.tier2Enabled;

  function updateS3(patch: Partial<KlioServerCreateFormState['s3']>) {
    update({ s3: { ...state.s3, ...patch } });
  }

  function updateSecretRef(field: 'accessKeyId' | 'secretAccessKey') {
    return (value: SecretKeyRef) => updateS3({ [field]: value });
  }

  return (
    <SectionBox headerProps={{ headerStyle: 'normal' }} title="Tier 2 (object store)">
      <FormControlLabel
        control={
          <Checkbox
            checked={enabled}
            disabled={readOnly}
            onChange={e => update({ tier2Enabled: e.target.checked })}
          />
        }
        label={
          readOnly
            ? 'Enabled (required for read-only servers)'
            : 'Enable Tier 2 replication to object storage'
        }
      />
      {enabled && (
        <>
          {readOnly && (
            <Alert severity="info" sx={{ mt: 2 }}>
              A read-only server serves another server&apos;s Tier 2 data: use the same Secret that
              server uses for its Tier 2 keys.
            </Alert>
          )}
          <EncryptionFields
            namespace={state.namespace}
            label="Encryption"
            value={state.tier2Encryption}
            onChange={tier2Encryption => update({ tier2Encryption })}
            idPrefix="create-klioserver-tier2-encryption"
            allowGenerate={!readOnly}
            generatedSecretName={generatedEncryptionSecretName(state.name || '<name>', 'tier2')}
            filePrefix={`${state.name || 'klio'}-tier2`}
          />

          <Typography variant="subtitle1" sx={{ mt: 2 }}>
            S3 configuration
          </Typography>
          <TextField
            fullWidth
            margin="normal"
            label={<RequiredLabel label="Bucket Name" required />}
            value={state.s3.bucketName}
            onChange={e => updateS3({ bucketName: e.target.value })}
          />
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            <TextField
              margin="normal"
              label="Prefix"
              placeholder="klio"
              value={state.s3.prefix}
              onChange={e => updateS3({ prefix: e.target.value })}
              sx={{ flex: 1, minWidth: 160 }}
            />
            <TextField
              margin="normal"
              label="Region"
              placeholder="us-east-1"
              value={state.s3.region}
              onChange={e => updateS3({ region: e.target.value })}
              sx={{ flex: 1, minWidth: 160 }}
            />
          </Box>
          <TextField
            fullWidth
            margin="normal"
            label="Endpoint"
            placeholder="https://s3-compatible:9000 (empty for AWS S3)"
            value={state.s3.endpoint}
            onChange={e => updateS3({ endpoint: e.target.value })}
          />

          <FormControl fullWidth margin="normal">
            <InputLabel id="create-klioserver-s3auth-label">
              <RequiredLabel label="S3 Authentication" required />
            </InputLabel>
            <Select
              labelId="create-klioserver-s3auth-label"
              label={<RequiredLabel label="S3 Authentication" required />}
              value={state.s3.useCredentials ? 'keys' : 'iamRole'}
              onChange={e => updateS3({ useCredentials: e.target.value === 'keys' })}
            >
              <MenuItem value="keys">Access Key / Secret Key</MenuItem>
              <MenuItem value="iamRole">IAM Role (pod role, e.g. IRSA)</MenuItem>
            </Select>
          </FormControl>

          {state.s3.useCredentials && (
            <>
              <SecretKeySelector
                idPrefix="create-klioserver-s3-accesskeyid"
                label="Access Key ID"
                namespace={state.namespace}
                value={state.s3.accessKeyId}
                onChange={updateSecretRef('accessKeyId')}
              />
              <SecretKeySelector
                idPrefix="create-klioserver-s3-secretaccesskey"
                label="Secret Access Key"
                namespace={state.namespace}
                value={state.s3.secretAccessKey}
                onChange={updateSecretRef('secretAccessKey')}
              />
            </>
          )}

          <FormControlLabel
            control={
              <Checkbox
                checked={state.s3.useCustomCa}
                onChange={e => updateS3({ useCustomCa: e.target.checked })}
              />
            }
            label="Custom CA bundle for the endpoint (e.g. self-signed storage cert)"
          />
          {state.s3.useCustomCa && (
            <FileReferenceFields
              namespace={state.namespace}
              label="Custom CA Bundle"
              value={state.s3.customCaBundle}
              onChange={customCaBundle => updateS3({ customCaBundle })}
              idPrefix="create-klioserver-s3-customca"
            />
          )}
        </>
      )}
    </SectionBox>
  );
}

function StorageTab({ state, update }: TabProps) {
  function toggleAccessMode(mode: string, checked: boolean) {
    update({
      accessModes: checked
        ? [...state.accessModes, mode]
        : state.accessModes.filter(m => m !== mode),
    });
  }

  return (
    <SectionBox headerProps={{ headerStyle: 'normal' }} title="Storage">
      <Typography variant="body2" color="text.secondary">
        Single PVC backing <code>/klio</code> — base backups, WAL, work queue and tier caches.
      </Typography>
      <StorageSizeClassFields
        idPrefix="create-klioserver-storage"
        sizeLabel="Storage Size"
        value={{ size: state.storageSize, storageClass: state.storageClass }}
        onChange={storage =>
          update({ storageSize: storage.size ?? '', storageClass: storage.storageClass })
        }
      />
      <Typography variant="subtitle2" sx={{ mt: 1 }}>
        Access Modes
      </Typography>
      {ACCESS_MODE_OPTIONS.map(mode => (
        <FormControlLabel
          key={mode}
          control={
            <Checkbox
              checked={state.accessModes.includes(mode)}
              onChange={e => toggleAccessMode(mode, e.target.checked)}
            />
          }
          label={mode}
        />
      ))}
    </SectionBox>
  );
}

export function CreateKlioServerPage() {
  const history = useHistory();
  const [tab, setTab] = useState<CreateTab>('general');
  const [state, setState] = useState<KlioServerCreateFormState>(defaultKlioServerFormState);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [manifestOverride, setManifestOverride] = useState<object | null>(null);
  const [dryRun, setDryRun] = useState<DryRunState>({ status: 'idle' });
  const [dryRunValidating, setDryRunValidating] = useState(false);

  const detectedImage = useDetectedKlioImage();
  const certManagerInstalled = useCertManagerCrdInstalled();

  function update(patch: Partial<KlioServerCreateFormState>) {
    setState(prev => ({ ...prev, ...patch }));
  }

  // Swap the static fallback for the installed operator's image once it's known, unless the
  // user has already typed something else.
  useEffect(() => {
    if (detectedImage) {
      setState(prev =>
        prev.image === DEFAULT_KLIO_IMAGE ? { ...prev, image: detectedImage } : prev
      );
    }
  }, [detectedImage]);

  const manifest = useMemo(() => buildKlioServerManifest(state), [state]);
  const certManagerResources = useMemo(() => buildKlioCertManagerResources(state), [state]);
  const encryptionSecrets = useMemo(() => buildKlioEncryptionSecrets(state), [state]);
  const redactedEncryptionSecrets = useMemo(
    () => buildKlioEncryptionSecrets(state, { redact: true }),
    [state]
  );
  const summary = useMemo(() => deriveKlioServerSummary(state), [state]);
  const existingNames = useExistingNames(state.namespace);

  // Everything submitted, in creation order: key Secrets and cert-manager objects first, so
  // what the server mounts is in place (or being issued) when its pod is scheduled.
  function buildPlan(server: object): PlannedCreate[] {
    return [
      ...encryptionSecrets.map(resource => ({
        resource: resource as PlannedResource,
        cls: K8s.ResourceClasses.Secret,
      })),
      ...(certManagerResources as PlannedResource[]).map(resource => ({
        resource,
        cls: resource.kind === 'Issuer' ? Issuer : Certificate,
      })),
      { resource: server as PlannedResource, cls: KlioServer },
    ];
  }

  const errors = useMemo(() => {
    const formErrors = getKlioServerValidationErrors(state);
    if (state.tlsMode === 'cert-manager' && certManagerInstalled === false) {
      formErrors.push('cert-manager is not installed: use existing Secrets for TLS.');
    }
    if (state.name && state.namespace) {
      formErrors.push(
        ...findNameConflicts(
          [...encryptionSecrets, ...certManagerResources, manifest] as PlannedResource[],
          { ...existingNames, Server: null }
        )
      );
    }
    return formErrors;
  }, [
    state,
    certManagerInstalled,
    encryptionSecrets,
    certManagerResources,
    manifest,
    existingNames,
  ]);
  const canSubmit = errors.length === 0 && !submitting;

  async function handleValidate() {
    setDryRunValidating(true);
    setDryRun({ status: 'validating' });
    const result = await validateDryRun(manifestOverride ?? manifest, body =>
      createAllOrNothing(buildPlan(body), true)
    );
    setDryRun(result);
    setDryRunValidating(false);
  }

  async function handleSubmit() {
    if (!canSubmit) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createAllOrNothing(buildPlan(manifestOverride ?? manifest));
      history.push(
        createRouteURL('CNPG Klio Server', { namespace: state.namespace, name: state.name })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Klio server');
      setSubmitting(false);
    }
  }

  function handleCancel() {
    history.push(createRouteURL('CNPG Klio Servers'));
  }

  const tabProps: TabProps = { state, update, detectedImage, certManagerInstalled };

  return (
    <Box
      sx={{
        maxWidth: 1280,
        mx: 'auto',
        pb: 2,
        pt: 2,
        // Halve the gap between each section title and its content (Headlamp's
        // SectionHeader pads all around by default). Scoped to this page, whose
        // only Grid containers are those headers.
        '& .MuiGrid-container': { paddingBottom: 1 },
      }}
    >
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        New Klio Server
      </Typography>
      <KlioExperimentalBanner />

      <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tabs
          value={tab}
          onChange={(_, next: CreateTab) => setTab(next)}
          variant="scrollable"
          scrollButtons="auto"
        >
          <Tab value="general" label="General" />
          <Tab value="tlsauth" label="TLS & Authentication" />
          <Tab value="tier1" label="Tier 1" />
          <Tab value="tier2" label="Tier 2" />
          <Tab value="storage" label="Storage" />
          <Tab value="yaml" label="YAML Preview" sx={{ fontWeight: 700 }} />
        </Tabs>
      </Box>

      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: { xs: '1fr', lg: '1fr 340px' },
          alignItems: 'start',
          mt: 2,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          {tab === 'general' && <GeneralTab {...tabProps} />}
          {tab === 'tlsauth' && <TlsAuthTab {...tabProps} />}
          {tab === 'tier1' && <Tier1Tab {...tabProps} />}
          {tab === 'tier2' && <Tier2Tab {...tabProps} />}
          {tab === 'storage' && <StorageTab {...tabProps} />}
          {tab === 'yaml' && (
            <SectionBox headerProps={{ headerStyle: 'normal' }} title="YAML Preview">
              <YamlPreview
                manifest={manifest}
                onOverrideChange={setManifestOverride}
                defaultExpanded
              />
              {redactedEncryptionSecrets.length + certManagerResources.length > 0 && (
                <YamlPreview
                  manifest={[...redactedEncryptionSecrets, ...certManagerResources]}
                  title="Generated resources (created before the server)"
                />
              )}
            </SectionBox>
          )}

          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
        </Box>

        <SectionBox
          headerProps={{ headerStyle: 'normal' }}
          title="Summary"
          sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}
        >
          <Box
            component="dl"
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr auto',
              rowGap: 1,
              columnGap: 2,
              m: 0,
              fontSize: 13,
            }}
          >
            {(
              [
                ['Name', summary.name],
                ['Mode', summary.mode],
                ['Image', summary.image],
                ['TLS', summary.tls],
                ['Storage', summary.storage],
                ['Tier 1', summary.tier1],
                ['Tier 2', summary.tier2],
              ] as [string, string][]
            ).map(([term, value]) => (
              <Box key={term} sx={{ display: 'contents' }}>
                <Typography component="dt" variant="body2" color="text.secondary">
                  {term}
                </Typography>
                <Typography
                  component="dd"
                  variant="body2"
                  sx={{ m: 0, fontWeight: 600, textAlign: 'right', wordBreak: 'break-word' }}
                >
                  {value}
                </Typography>
              </Box>
            ))}
          </Box>
          {errors.length > 0 && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Still missing before the server can be created:
              <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {errors.map(err => (
                  <li key={err}>{err}</li>
                ))}
              </Box>
            </Alert>
          )}
          {dryRun.status === 'idle' && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Not validated yet — form checks only. Dry-run is on demand.
            </Alert>
          )}
          {dryRun.status === 'validating' && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Validating via dry-run…
            </Alert>
          )}
          {dryRun.status === 'passed' && (
            <Alert severity="success" sx={{ mt: 2 }}>
              Dry-run passed.
            </Alert>
          )}
          {dryRun.status === 'failed' && (
            <Alert severity="error" sx={{ mt: 2 }}>
              Dry-run failed: {dryRun.errors.join('; ')}
            </Alert>
          )}
          <Box sx={{ display: 'flex', gap: 1, mt: 1, flexWrap: 'wrap' }}>
            <Button
              variant="outlined"
              size="small"
              disabled={dryRunValidating}
              onClick={handleValidate}
            >
              Validate via dry-run
            </Button>
            <Button variant="outlined" size="small" onClick={handleCancel}>
              Cancel
            </Button>
            <AuthDisabledButton
              item={KlioServer}
              authVerb="create"
              deniedMessage="You don't have permission to create Klio Servers."
            >
              <Button
                variant="contained"
                color="primary"
                size="small"
                disabled={!canSubmit}
                onClick={handleSubmit}
              >
                Create server
              </Button>
            </AuthDisabledButton>
          </Box>
        </SectionBox>
      </Box>
    </Box>
  );
}

export function getKlioServerCreateUrl(): string {
  return createRouteURL('CNPG Klio Server New');
}
