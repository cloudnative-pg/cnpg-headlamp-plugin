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
import { useMemo, useState } from 'react';
import { useHistory } from 'react-router-dom';
import { Certificate } from '../../../resources/certManager';
import { KlioServer } from '../../../resources/klioServer';
import { PluginConfiguration } from '../../../resources/pluginConfiguration';
import { DryRunState, validateDryRun } from '../../clusters/create/types';
import { AuthDisabledButton } from '../../common/AuthDisabledButton';
import { ImmutableNote } from '../../common/ImmutableNote';
import { FileReferenceFields, TlsIdentityFields } from '../../common/KlioSecretFileFields';
import {
  createAllOrNothing,
  findNameConflicts,
  PlannedCreate,
  PlannedResource,
} from '../../common/plannedResources';
import { RequiredLabel } from '../../common/RequiredLabel';
import { useCertManagerCrdInstalled, useExistingNames } from '../../common/useExistingNames';
import { YamlPreview } from '../../common/YamlPreview';
import { klioCertManagerNames, KlioTlsMode } from '../../klioservers/create/types';
import {
  buildKlioConfigCertificates,
  buildKlioConfigManifest,
  defaultKlioConfigFormState,
  deriveKlioConfigSummary,
  getKlioConfigServerSetupErrors,
  getKlioConfigValidationErrors,
  klioClientCertificateName,
  KlioConfigCreateFormState,
  KlioConfigMode,
  klioServerAddress,
} from './types';

const { createRouteURL } = Router;

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

type CreateTab = 'general' | 'retention' | 'yaml';

type UpdateFn = (patch: Partial<KlioConfigCreateFormState>) => void;

// `retention.latest` and `retention.recoveryWindowDays` for one tier: how many of the most
// recent backups Klio keeps, and how many days back it must be able to recover to.
// The CRD allows at most one of them, so filling one disables the other. Empty leaves both
// unset (every backup is kept); `latest: 0` is the same as unset.
function RetentionField({
  latest,
  days,
  onLatestChange,
  onDaysChange,
  disabled,
  id,
}: {
  latest: string;
  days: string;
  onLatestChange: (value: string) => void;
  onDaysChange: (value: string) => void;
  disabled?: boolean;
  id: string;
}) {
  return (
    <>
      <TextField
        id={id}
        margin="normal"
        label="Backups to keep"
        type="number"
        inputProps={{ min: 0 }}
        disabled={disabled || days.trim() !== ''}
        value={latest}
        onChange={e => onLatestChange(e.target.value)}
        helperText="The most recent backups are kept. Can't be combined with a recovery window. Leave empty or set 0 to keep every backup."
        sx={{ maxWidth: 360, display: 'flex' }}
      />
      <TextField
        id={`${id}-days`}
        margin="normal"
        label="Recovery window (days)"
        type="number"
        inputProps={{ min: 1 }}
        disabled={disabled || latest.trim() !== ''}
        value={days}
        onChange={e => onDaysChange(e.target.value)}
        helperText="Keeps the backups needed to recover to any point in time within this many days. Can't be combined with backups to keep. With neither set, every backup is kept."
        sx={{ maxWidth: 360, display: 'flex' }}
      />
    </>
  );
}

interface TabProps {
  state: KlioConfigCreateFormState;
  update: UpdateFn;
  /** `null` while the CRD list is loading. */
  certManagerInstalled: boolean | null;
}

const OTHER_SERVER = '__other__';

function GeneratedClientCertDetails({ state }: { state: KlioConfigCreateFormState }) {
  const certificate = klioClientCertificateName(state.name || '<name>');
  const server = state.serverName || '<server>';
  const names = klioCertManagerNames(server);
  const rows: [string, string][] = [
    ['Client certificate', `Secret ${certificate}, CN klio@${state.clusterName || '<cluster>'}`],
    ['Issued by', `Issuer ${names.clientCaIssuer}`],
    ['Server CA', `Secret ${names.serverCa} (only ca.crt is mounted)`],
  ];
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2, mt: 2 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Issues a client certificate from the CA the Klio Server form generated for{' '}
        <code>{server}</code> (90 days, renewed 15 days before expiry). Its Common Name ties it to
        the cluster name above. Creation is refused if the certificate name is already taken.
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
    </Box>
  );
}

function GeneralTab({ state, update, certManagerInstalled }: TabProps) {
  const [namespaces] = K8s.ResourceClasses.Namespace.useList();
  const [servers] = KlioServer.useList({ namespace: state.namespace });
  const serversHere = (servers ?? []).filter(s => s.getNamespace() === state.namespace);
  const nameInvalid = !!state.name && !NAME_PATTERN.test(state.name);

  return (
    <>
      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Config identity">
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
            <InputLabel id="create-klioconfig-namespace-label">
              <RequiredLabel label="Namespace" required />
            </InputLabel>
            <Select
              labelId="create-klioconfig-namespace-label"
              label={<RequiredLabel label="Namespace" required />}
              value={state.namespace}
              onChange={e =>
                update({
                  namespace: e.target.value,
                  serverName: '',
                  clientIdentity: { secretName: '', certPath: '', keyPath: '' },
                  serverCa: { secretName: '', path: '' },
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

      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Server connection">
        <FormControl fullWidth margin="normal">
          <InputLabel id="create-klioconfig-server-label">Klio Server</InputLabel>
          <Select
            labelId="create-klioconfig-server-label"
            label="Klio Server"
            value={state.serverName || OTHER_SERVER}
            onChange={e => {
              const serverName = e.target.value === OTHER_SERVER ? '' : e.target.value;
              update({
                serverName,
                serverAddress: serverName
                  ? klioServerAddress(serverName, state.namespace)
                  : state.serverAddress,
              });
            }}
          >
            {serversHere.map(server => (
              <MenuItem key={server.getName()} value={server.getName()}>
                {server.getName()}
              </MenuItem>
            ))}
            <MenuItem value={OTHER_SERVER}>Another server (enter its address)</MenuItem>
          </Select>
        </FormControl>
        <TextField
          fullWidth
          margin="normal"
          label={<RequiredLabel label="Server Address" required />}
          placeholder="server-sample.default"
          helperText="Service name, FQDN or external address. Base backups use port 51515, WAL streaming 52000."
          value={state.serverAddress}
          onChange={e => update({ serverAddress: e.target.value })}
        />
        <TextField
          fullWidth
          margin="normal"
          label={<RequiredLabel label="Cluster Name" required />}
          placeholder="cluster-example"
          value={state.clusterName}
          onChange={e => update({ clusterName: e.target.value })}
        />
        <Alert severity="warning" sx={{ mt: 1 }}>
          Must be unique among all clusters using the same Klio server, across namespaces —
          otherwise WAL streaming is rejected with a system-ID mismatch.
        </Alert>
        <FormControl fullWidth margin="normal">
          <InputLabel id="create-klioconfig-mode-label">
            <RequiredLabel label="Mode" required />
          </InputLabel>
          <Select
            labelId="create-klioconfig-mode-label"
            label={<RequiredLabel label="Mode" required />}
            value={state.mode}
            onChange={e => update({ mode: e.target.value as KlioConfigMode })}
          >
            <MenuItem value="standard">Standard — backup and restore</MenuItem>
            <MenuItem value="read-only">Read-only — restore from Tier 2 only</MenuItem>
          </Select>
        </FormControl>
        <Typography variant="body2" color="text.secondary">
          <ImmutableNote /> Read-only configs recover from Tier 2 only — no Tier 1, no backups.
        </Typography>
      </SectionBox>

      <SectionBox headerProps={{ headerStyle: 'normal' }} title="TLS & Authentication">
        <Typography variant="body2" color="text.secondary">
          mTLS between this cluster and the Klio server: the instances present the client identity,
          and validate the server against the CA bundle.
        </Typography>
        <FormControl margin="normal">
          <FormLabel id="create-klioconfig-tlsmode-label">Certificates</FormLabel>
          <RadioGroup
            aria-labelledby="create-klioconfig-tlsmode-label"
            value={state.tlsMode}
            onChange={e => update({ tlsMode: e.target.value as KlioTlsMode })}
          >
            <FormControlLabel
              value="cert-manager"
              control={<Radio />}
              label="Generate a client certificate with cert-manager (server in this namespace)"
            />
            <FormControlLabel value="existing" control={<Radio />} label="Use existing Secrets" />
          </RadioGroup>
        </FormControl>
        {state.tlsMode === 'cert-manager' ? (
          certManagerInstalled === false ? (
            <Alert
              severity="error"
              action={
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => update({ tlsMode: 'existing' })}
                >
                  Use existing Secrets
                </Button>
              }
            >
              cert-manager is not installed on this cluster.
            </Alert>
          ) : (
            <GeneratedClientCertDetails state={state} />
          )
        ) : (
          <ExistingTlsFields state={state} update={update} />
        )}
      </SectionBox>
    </>
  );
}

function ExistingTlsFields({ state, update }: Pick<TabProps, 'state' | 'update'>) {
  return (
    <>
      <TlsIdentityFields
        namespace={state.namespace}
        label="Client identity"
        value={state.clientIdentity}
        onChange={clientIdentity => update({ clientIdentity })}
        idPrefix="create-klioconfig-client"
      />
      <FileReferenceFields
        namespace={state.namespace}
        label="Server CA"
        value={state.serverCa}
        onChange={serverCa => update({ serverCa })}
        idPrefix="create-klioconfig-server"
      />
    </>
  );
}

function RetentionTab({ state, update }: TabProps) {
  const readOnly = state.mode === 'read-only';

  return (
    <>
      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Tier 1 retention">
        {readOnly ? (
          <Alert severity="info">Tier 1 is not available in read-only mode.</Alert>
        ) : (
          <RetentionField
            id="create-klioconfig-tier1-retention"
            latest={state.tier1RetentionLatest}
            days={state.tier1RetentionDays}
            onLatestChange={tier1RetentionLatest => update({ tier1RetentionLatest })}
            onDaysChange={tier1RetentionDays => update({ tier1RetentionDays })}
          />
        )}
      </SectionBox>

      <SectionBox headerProps={{ headerStyle: 'normal' }} title="Tier 2">
        <FormControlLabel
          control={
            <Checkbox
              checked={readOnly ? false : state.tier2EnableBackup}
              disabled={readOnly}
              onChange={e => update({ tier2EnableBackup: e.target.checked })}
            />
          }
          label={
            readOnly
              ? 'Enable backups to Tier 2 (not allowed in read-only mode)'
              : 'Enable backups to Tier 2'
          }
        />
        <FormControlLabel
          control={
            <Checkbox
              checked={readOnly ? true : state.tier2EnableRecovery}
              disabled={readOnly}
              onChange={e => update({ tier2EnableRecovery: e.target.checked })}
            />
          }
          label={
            readOnly
              ? 'Enable recovery from Tier 2 (required in read-only mode)'
              : 'Enable recovery from Tier 2'
          }
        />
        <Typography variant="subtitle2" sx={{ mt: 1 }}>
          Tier 2 retention
        </Typography>
        <RetentionField
          id="create-klioconfig-tier2-retention"
          latest={state.tier2RetentionLatest}
          days={state.tier2RetentionDays}
          disabled={!readOnly && !state.tier2EnableBackup && !state.tier2EnableRecovery}
          onLatestChange={tier2RetentionLatest => update({ tier2RetentionLatest })}
          onDaysChange={tier2RetentionDays => update({ tier2RetentionDays })}
        />
      </SectionBox>
    </>
  );
}

export function CreateKlioConfigPage() {
  const history = useHistory();
  const [tab, setTab] = useState<CreateTab>('general');
  const [state, setState] = useState<KlioConfigCreateFormState>(defaultKlioConfigFormState);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [manifestOverride, setManifestOverride] = useState<object | null>(null);
  const [dryRun, setDryRun] = useState<DryRunState>({ status: 'idle' });
  const [dryRunValidating, setDryRunValidating] = useState(false);

  function update(patch: Partial<KlioConfigCreateFormState>) {
    setState(prev => ({ ...prev, ...patch }));
  }

  const certManagerInstalled = useCertManagerCrdInstalled();
  const existingNames = useExistingNames(state.namespace);
  const manifest = useMemo(() => buildKlioConfigManifest(state), [state]);
  const certificates = useMemo(() => buildKlioConfigCertificates(state), [state]);
  const summary = useMemo(() => deriveKlioConfigSummary(state), [state]);
  const errors = useMemo(() => {
    const formErrors = getKlioConfigValidationErrors(state);
    if (state.tlsMode === 'cert-manager' && certManagerInstalled === false) {
      formErrors.push('cert-manager is not installed: use existing Secrets for TLS.');
    }
    formErrors.push(...getKlioConfigServerSetupErrors(state, existingNames));
    if (state.name && state.namespace) {
      formErrors.push(...findNameConflicts(certificates as PlannedResource[], existingNames));
    }
    return formErrors;
  }, [state, certManagerInstalled, existingNames, certificates]);

  // The client certificate first, so its Secret is being issued by the time a cluster
  // starts using this config.
  function buildPlan(config: object): PlannedCreate[] {
    return [
      ...(certificates as PlannedResource[]).map(resource => ({ resource, cls: Certificate })),
      { resource: config as PlannedResource, cls: PluginConfiguration },
    ];
  }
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
        createRouteURL('CNPG Klio Config', { namespace: state.namespace, name: state.name })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Klio client config');
      setSubmitting(false);
    }
  }

  function handleCancel() {
    history.push(createRouteURL('CNPG Klio Configs'));
  }

  const tabProps: TabProps = { state, update, certManagerInstalled };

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
        New Klio Client Config
      </Typography>

      <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tabs
          value={tab}
          onChange={(_, next: CreateTab) => setTab(next)}
          variant="scrollable"
          scrollButtons="auto"
        >
          <Tab value="general" label="General" />
          <Tab value="retention" label="Retention" />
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
          {tab === 'retention' && <RetentionTab {...tabProps} />}
          {tab === 'yaml' && (
            <SectionBox headerProps={{ headerStyle: 'normal' }} title="YAML Preview">
              <YamlPreview
                manifest={manifest}
                onOverrideChange={setManifestOverride}
                defaultExpanded
              />
              {certificates.length > 0 && (
                <YamlPreview
                  manifest={certificates}
                  title="Generated resources (created before the config)"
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
                ['Server', summary.server],
                ['TLS', summary.tls],
                ['Cluster', summary.cluster],
                ['Mode', summary.mode],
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
              Still missing before the config can be created:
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
              item={PluginConfiguration}
              authVerb="create"
              deniedMessage="You don't have permission to create Klio Client Configs."
            >
              <Button
                variant="contained"
                color="primary"
                size="small"
                disabled={!canSubmit}
                onClick={handleSubmit}
              >
                Create config
              </Button>
            </AuthDisabledButton>
          </Box>
        </SectionBox>
      </Box>
    </Box>
  );
}

export function getKlioConfigCreateUrl(): string {
  return createRouteURL('CNPG Klio Config New');
}
