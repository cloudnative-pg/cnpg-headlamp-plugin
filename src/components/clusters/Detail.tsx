import { Icon } from '@iconify/react';
import { K8s, Router } from '@kinvolk/headlamp-plugin/lib';
import {
  ActionButton,
  AuthVisible,
  DeleteButton,
  EditButton,
  Loader,
  ResourceLink,
  SectionBox,
  SectionHeader,
  SimpleTable,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import Event from '@kinvolk/headlamp-plugin/lib/K8s/event';
import { formatDuration, localeDate } from '@kinvolk/headlamp-plugin/lib/Utils';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import { alpha, useTheme } from '@mui/material/styles';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { ReactNode, Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Redirect, useHistory, useParams } from 'react-router-dom';
import { Backup } from '../../resources/backup';
import { Cluster } from '../../resources/cluster';
import { FailoverQuorum } from '../../resources/failoverQuorum';
import { Pooler } from '../../resources/pooler';
import { ScheduledBackup } from '../../resources/scheduledbackup';
import { launchBackupCreate } from '../backups/Create';
import { BackupPhaseLabel } from '../backups/List';
import { CnpgLogo } from '../common/CnpgLogo';
import { Pod, PodPhaseLabel, PodStatusLabel } from '../common/podActions';
import { ViewLogsButton } from '../common/podLogs';
import {
  PortForwardButton,
  PortForwardChip,
  PortForwardEntry,
  usePostgresPortForwards,
} from '../common/podPortForward';
import { OpenTerminalButton } from '../common/podTerminal';
import {
  CHECKPOINTING,
  CNPG_REPLICATION,
  GENERAL_HEALTH,
  groupMetricsByCategory,
  POSTGRES_METRICS,
  PostgresMetric,
} from '../common/postgresMetrics';
import {
  extensionsWithUpdate,
  formatBytes,
  groupSeriesByLabel,
  maxMetric,
  PodMetricsResult,
  PrometheusSeries,
  scalarMetric,
  sumMetric,
  usePodMetrics,
} from '../common/promScrape';
import { StatusChip, StatusIcon } from '../common/SeverityStatus';
import { PoolerStatusLabel } from '../poolers/List';
import {
  ScheduledBackupScheduleLabel,
  ScheduledBackupSuspendLabel,
} from '../scheduledbackups/List';
import { launchConnectActivity } from './connect';
import { FenceAction } from './fence';
import { ForkClusterAction } from './fork';
import { PrimaryHeartbeat } from './heartbeat';
import { HibernateDetailAction } from './hibernate';
import { LogsTab } from './logs/LogsTab';
import { PostgresqlConfigSection } from './postgresqlConfig/PostgresqlConfigSection';
import { ScaleAction } from './scale';
import { SwitchoverAction } from './switchover';

const { createRouteURL } = Router;

type Pvc = InstanceType<typeof K8s.ResourceClasses.PersistentVolumeClaim>;
type KubeEvent = InstanceType<typeof Event>;

function sortByName<T extends { getName(): string }>(items: T[] | null | undefined): T[] {
  return [...(items ?? [])].sort((a, b) => a.getName().localeCompare(b.getName()));
}

/** Formats an ISO timestamp as "Apr 22, 2026, 10:30 AM". */
function formatCreatedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}
/** Extracts "17.6" from "ghcr.io/cloudnative-pg/postgresql:17.6". Returns '-' when unknown. */
function parsePostgresVersion(image: string | undefined): string {
  if (!image) {
    return '-';
  }
  const withoutDigest = image.split('@')[0];
  const tag = withoutDigest.split(':').pop() ?? '';
  return tag || '-';
}

/** Parses a Kubernetes quantity ("1Gi", "250Gi", "500Mi", "10G") into bytes. */
function parseQuantityToBytes(quantity: string | undefined): number {
  if (!quantity) {
    return 0;
  }
  const match = quantity.trim().match(/^([0-9.]+)\s*([A-Za-z]*)$/);
  if (!match) {
    return 0;
  }
  const value = Number(match[1]);
  if (Number.isNaN(value)) {
    return 0;
  }
  const unit = match[2];
  const factors: Record<string, number> = {
    '': 1,
    k: 1000,
    M: 1000 ** 2,
    G: 1000 ** 3,
    T: 1000 ** 4,
    P: 1000 ** 5,
    E: 1000 ** 6,
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
    Pi: 1024 ** 5,
    Ei: 1024 ** 6,
  };
  return value * (factors[unit] ?? 1);
}

// Logs and terminal are everyday actions, so they stay inline. Switchover and fencing are
// administrative/emergency operations, so they live behind this per-row kebab menu — keeping
// the Actions column to three icons (logs, terminal, menu) also stops it wrapping onto two
// rows. The menu closes only after a dialog is confirmed, never when one opens: the actions
// live inside the menu, so closing it first would unmount them and kill the dialog's state.
function InstanceActionsMenu({ cluster, pod }: { cluster: Cluster; pod: Pod }) {
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const open = Boolean(anchorEl);
  const closeMenu = () => setAnchorEl(null);

  return (
    <>
      <Tooltip title="More actions">
        <IconButton
          aria-label="More actions"
          size="small"
          onClick={e => setAnchorEl(e.currentTarget)}
          aria-haspopup="menu"
          aria-expanded={open ? 'true' : undefined}
        >
          <Icon icon="mdi:dots-vertical" />
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchorEl} open={open} onClose={closeMenu}>
        {pod.getName() !== cluster.currentPrimary && !cluster.isSwitchoverInProgress && (
          <SwitchoverAction
            cluster={cluster}
            pod={pod}
            buttonStyle="menu"
            afterConfirm={closeMenu}
          />
        )}
        <FenceAction cluster={cluster} pod={pod} buttonStyle="menu" afterConfirm={closeMenu} />
      </Menu>
    </>
  );
}

function InstanceActions({ cluster, pod }: { cluster: Cluster; pod: Pod }) {
  return (
    <>
      <ViewLogsButton pod={pod} />
      <OpenTerminalButton pod={pod} />
      <InstanceActionsMenu cluster={cluster} pod={pod} />
    </>
  );
}

// Bootstrap job pods (initdb/join/full-recovery/...) don't have a running container to exec
// into once complete, so only logs make sense here — no terminal action.
function JobActions({ pod }: { pod: Pod }) {
  return <ViewLogsButton pod={pod} />;
}

function InstanceRoleLabel({ pod }: { pod: Pod }) {
  const role = pod.metadata.labels?.['cnpg.io/instanceRole'] ?? '-';
  const isReady = pod.status.containerStatuses?.every(container => container.ready) ?? false;

  if (!isReady) {
    return <StatusLabel status="error">{role} (not ready)</StatusLabel>;
  }
  switch (role) {
    case 'primary':
      return <StatusLabel status="success">primary</StatusLabel>;
    case 'replica':
      return <StatusLabel status="">replica</StatusLabel>;
    case 'unhealthy':
      return <StatusLabel status="error">unhealthy</StatusLabel>;
    default:
      return <>{role}</>;
  }
}

// Same name/value look as Headlamp's NameValueTable, but with a wider first column so long
// labels ("Last successful backup", "PostgreSQL Image", ...) stay readable instead of wrapping.
function InfoTable({ rows }: { rows: { name: ReactNode; value: ReactNode }[] }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
      {rows.map((row, i) => (
        <Box
          key={i}
          sx={{
            display: 'flex',
            borderBottom: i < rows.length - 1 ? '1px solid' : 'none',
            borderColor: 'divider',
          }}
        >
          <Box
            component="dt"
            sx={{
              width: '42%',
              flexShrink: 0,
              p: '7px 12px',
              color: 'text.secondary',
              wordBreak: 'break-word',
            }}
          >
            {row.name}
          </Box>
          <Box
            component="dd"
            sx={{ m: 0, flex: 1, minWidth: 0, p: '7px 12px', overflowWrap: 'anywhere' }}
          >
            {row.value}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

function StatCard({
  icon,
  title,
  value,
  adornment,
  bareIcon,
}: {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  /** Shown at the right edge of the card. */
  adornment?: ReactNode;
  bareIcon?: boolean;
}) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent
        sx={{
          display: 'flex',
          gap: 1,
          alignItems: 'center',
          py: 1,
          px: 1.5,
          '&:last-child': { pb: 1 },
        }}
      >
        {bareIcon ? (
          <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>{icon}</Box>
        ) : (
          <Box
            sx={{
              width: 32,
              height: 32,
              borderRadius: 1.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'action.hover',
              flexShrink: 0,
            }}
          >
            {icon}
          </Box>
        )}
        <Box sx={{ minWidth: 0, lineHeight: 1.2 }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          <Typography
            variant="body1"
            sx={{ fontWeight: 700, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis' }}
          >
            {value}
          </Typography>
        </Box>
        {adornment && <Box sx={{ ml: 'auto' }}>{adornment}</Box>}
      </CardContent>
    </Card>
  );
}

function SummaryStrip({
  cluster,
  onShowQuorum,
}: {
  cluster: Cluster;
  /** Set only while failover quorum is active. */
  onShowQuorum?: () => void;
}) {
  const [pvcs] = K8s.ResourceClasses.PersistentVolumeClaim.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()}`,
  });

  const storageValue = useMemo(() => {
    if (pvcs && pvcs.length > 0) {
      const totalBytes = pvcs.reduce(
        (total, pvc) =>
          total +
          parseQuantityToBytes(
            pvc.status?.capacity?.storage ?? pvc.spec?.resources?.requests?.storage
          ),
        0
      );
      if (totalBytes > 0) {
        return formatBytes(totalBytes);
      }
    }
    const perInstance = cluster.spec.storage?.size;
    if (perInstance) {
      const totalBytes = parseQuantityToBytes(perInstance) * Math.max(cluster.instances, 1);
      if (totalBytes > 0) {
        return formatBytes(totalBytes);
      }
      return perInstance;
    }
    return '-';
  }, [pvcs, cluster]);

  return (
    <Grid container spacing={2}>
      <Grid item xs={12} sm={6} md={4} lg={2.4}>
        <StatCard
          icon={<Icon icon="mdi:hexagon-multiple-outline" width={18} height={18} />}
          title="Status"
          value={<StatusChip status={cluster.phaseStatus} />}
          adornment={
            onShowQuorum && (
              <Tooltip title="Failover quorum is active: a standby is promoted automatically only when it is certain that no confirmed write would be lost. Click for details.">
                <IconButton
                  aria-label="Failover quorum is active, show details"
                  size="small"
                  color="info"
                  onClick={onShowQuorum}
                >
                  <Icon icon="mdi:shield-check-outline" width={20} height={20} />
                </IconButton>
              </Tooltip>
            )
          }
        />
      </Grid>
      <Grid item xs={12} sm={6} md={4} lg={2.4}>
        <StatCard
          icon={<CnpgLogo size={24} />}
          title="PostgreSQL"
          value={parsePostgresVersion(cluster.image ?? cluster.spec.imageName)}
          bareIcon
        />
      </Grid>
      <Grid item xs={12} sm={6} md={4} lg={2.4}>
        <StatCard
          icon={<Icon icon="mdi:server-outline" width={18} height={18} />}
          title="Instances"
          value={`${cluster.readyInstances} / ${cluster.instances} Ready`}
        />
      </Grid>
      <Grid item xs={12} sm={6} md={4} lg={2.4}>
        <StatCard
          icon={<Icon icon="mdi:crown-outline" width={18} height={18} />}
          title="Primary"
          value={cluster.currentPrimary ?? '-'}
          adornment={
            <PrimaryHeartbeat
              key={`${cluster.cluster}/${cluster.getNamespace()}/${cluster.getName()}`}
              name={cluster.getName()}
              namespace={cluster.getNamespace()!}
              cluster={cluster.cluster}
            />
          }
        />
      </Grid>
      <Grid item xs={12} sm={6} md={4} lg={2.4}>
        <StatCard
          icon={<Icon icon="mdi:harddisk" width={18} height={18} />}
          title="Storage"
          value={storageValue}
        />
      </Grid>
    </Grid>
  );
}

function InstanceNode({
  pod,
  emphasis,
  clusterName,
  forward,
  onForwardChanged,
}: {
  pod: Pod;
  emphasis: 'primary' | 'standby';
  clusterName: string;
  forward?: PortForwardEntry;
  onForwardChanged: () => void;
}) {
  const isReady =
    pod.status.conditions?.some(c => c.type === 'Ready' && c.status === 'True') ?? false;
  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: emphasis === 'primary' ? 'success.main' : 'divider',
        borderRadius: 2,
        p: 1.5,
        minWidth: 140,
        maxWidth: 220,
        flex: 1,
        bgcolor: theme => {
          const green = theme.palette.mode === 'dark' ? '#66bb6a' : '#2e7d32';
          return emphasis === 'primary'
            ? alpha(green, theme.palette.mode === 'dark' ? 0.16 : 0.1)
            : alpha(theme.palette.grey[500], theme.palette.mode === 'dark' ? 0.18 : 0.12);
        },
        textAlign: 'center',
      }}
    >
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
        {emphasis === 'primary' ? 'Primary' : 'Standby'}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-word' }}>
        <ResourceLink resource={pod} />
      </Typography>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 0.5,
          mt: 0.5,
        }}
      >
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            bgcolor: theme =>
              isReady ? (theme.palette.mode === 'dark' ? '#66bb6a' : '#2e7d32') : 'warning.main',
          }}
        />
        <Typography variant="caption" color="text.secondary">
          {isReady ? 'Ready' : pod.status.phase ?? 'Not ready'}
        </Typography>
      </Box>
      <Box sx={{ mt: 0.5, display: 'flex', justifyContent: 'center', gap: 0.5 }}>
        <ViewLogsButton pod={pod} />
        <OpenTerminalButton pod={pod} />
        <PortForwardButton
          pod={pod}
          clusterName={clusterName}
          role={emphasis}
          forward={forward}
          onChanged={onForwardChanged}
        />
      </Box>
      {forward && <PortForwardChip label={`localhost:${forward.port}`} sx={{ mt: 0.5 }} />}
    </Box>
  );
}

function ClusterTopology({ cluster }: { cluster: Cluster }) {
  const [pods] = K8s.ResourceClasses.Pod.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()},cnpg.io/podRole=instance`,
  });

  const { forwards, refresh: refreshForwards } = usePostgresPortForwards(
    cluster.cluster,
    cluster.getNamespace()
  );
  const sorted = useMemo(() => sortByName(pods), [pods]);
  const primaryName = cluster.currentPrimary;
  const primary = sorted.find(pod => pod.getName() === primaryName) ?? null;
  const standbys = sorted.filter(pod => pod.getName() !== primary?.getName());

  return (
    <SectionBox title="Cluster Topology" headerProps={{ titleSideActions: [] }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        PostgreSQL instances and replication status
      </Typography>
      {!pods ? (
        <Typography variant="body2" color="text.secondary">
          Loading instances…
        </Typography>
      ) : sorted.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No instance pods found yet.
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
          {primary && (
            <InstanceNode
              key={primary.getName()}
              pod={primary}
              emphasis="primary"
              clusterName={cluster.getName()}
              forward={forwards.get(primary.getName())}
              onForwardChanged={refreshForwards}
            />
          )}
          {standbys.length > 0 && (
            <>
              <Box
                sx={{
                  width: 2,
                  height: 16,
                  bgcolor: 'divider',
                }}
              />
              <Box
                sx={{
                  display: 'flex',
                  gap: 2,
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  width: '100%',
                }}
              >
                {standbys.map(pod => (
                  <InstanceNode
                    key={pod.getName()}
                    pod={pod}
                    emphasis="standby"
                    clusterName={cluster.getName()}
                    forward={forwards.get(pod.getName())}
                    onForwardChanged={refreshForwards}
                  />
                ))}
              </Box>
            </>
          )}
        </Box>
      )}
    </SectionBox>
  );
}

function Sparkline({ points }: { points: number[] }) {
  const theme = useTheme();
  const width = 120;
  const height = 36;
  if (points.length === 0) {
    return <Box sx={{ width: '100%', height }} />;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const step = points.length > 1 ? width / (points.length - 1) : 0;
  const coords = points.map(
    (p, i) =>
      `${(i * step).toFixed(1)},${(height - 3 - ((p - min) / span) * (height - 6)).toFixed(1)}`
  );
  // A single sample has no trend yet — draw it as a flat dotted line.
  const line =
    points.length === 1
      ? `0,${coords[0].split(',')[1]} ${width},${coords[0].split(',')[1]}`
      : coords.join(' ');
  const color = theme.palette.primary.main;
  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <polygon points={`0,${height} ${line} ${width},${height}`} fill={color} opacity={0.12} />
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={points.length === 1 ? '3 3' : undefined}
      />
    </svg>
  );
}

function PerformanceTile({
  title,
  value,
  caption,
  info,
  history,
}: {
  title: string;
  value: string;
  caption: string;
  info: ReactNode;
  history: number[];
}) {
  return (
    <Box
      sx={{
        position: 'relative',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        p: 1.5,
        height: '100%',
      }}
    >
      <Tooltip title={info}>
        <span style={{ position: 'absolute', top: 4, right: 4, display: 'flex' }}>
          <Icon icon="mdi:information-outline" width={14} height={14} />
        </span>
      </Tooltip>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, pr: 2 }}>
        {title}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mt: 1 }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Sparkline points={history} />
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {value}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {caption}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

function PerformanceOverview({ cluster }: { cluster: Cluster }) {
  const [pods] = K8s.ResourceClasses.Pod.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()},cnpg.io/podRole=instance`,
  });
  const [refreshSeconds, setRefreshSeconds] = useState(15);
  const primaryPod = pods?.find(pod => pod.getName() === cluster.currentPrimary) ?? null;
  const result = usePodMetrics(primaryPod, refreshSeconds);

  const stats = useMemo(() => {
    if (!result.series) {
      return null;
    }
    const activeConnections = sumMetric(result.series, 'cnpg_backends_total', {
      label: 'usename',
      values: ['streaming_replica', 'cnpg_metrics_exporter'],
    });
    const maxConnections = scalarMetric(result.series, 'cnpg_pg_settings_max_connections');
    const hit = sumMetric(result.series, 'cnpg_pg_stat_database_blks_hit');
    const read = sumMetric(result.series, 'cnpg_pg_stat_database_blks_read');
    const cacheHit = hit + read === 0 ? 0 : (hit * 100) / (hit + read);
    const lagBytes = maxMetric(result.series, 'cnpg_pg_stat_replication_replay_diff_bytes');
    const dbSize = sumMetric(result.series, 'cnpg_pg_database_size_bytes');
    return { activeConnections, maxConnections, cacheHit, lagBytes, dbSize };
  }, [result.series]);

  // Accumulates one sample per successful scrape so each tile can draw a live trend
  // sparkline, screenshot-style. Capped so an always-open page can't grow unbounded.
  const [history, setHistory] = useState<{
    connections: number[];
    cacheHit: number[];
    lag: number[];
    size: number[];
  }>({ connections: [], cacheHit: [], lag: [], size: [] });

  useEffect(() => {
    if (!stats) {
      return;
    }
    setHistory(prev => ({
      connections: [...prev.connections, stats.activeConnections].slice(-24),
      cacheHit: [...prev.cacheHit, stats.cacheHit].slice(-24),
      lag: [...prev.lag, stats.lagBytes].slice(-24),
      size: [...prev.size, stats.dbSize].slice(-24),
    }));
  }, [stats]);

  return (
    <SectionBox
      title="Performance"
      headerProps={{
        titleSideActions: [],
        actions: [
          <Select
            key="refresh-interval"
            size="small"
            value={refreshSeconds}
            onChange={e => setRefreshSeconds(Number(e.target.value))}
            sx={{ minWidth: 140 }}
          >
            <MenuItem value={0}>Last 1 hour</MenuItem>
            <MenuItem value={1}>Refresh 1s</MenuItem>
            <MenuItem value={5}>Refresh 5s</MenuItem>
            <MenuItem value={15}>Refresh 15s</MenuItem>
            <MenuItem value={30}>Refresh 30s</MenuItem>
            <MenuItem value={60}>Refresh 60s</MenuItem>
          </Select>,
        ],
      }}
    >
      {result.loading && !result.series ? (
        <Typography variant="body2" color="text.secondary">
          Loading live metrics from primary…
        </Typography>
      ) : result.error ? (
        <Typography variant="body2" color="error">
          Metrics unavailable: {result.error}
        </Typography>
      ) : stats ? (
        <Grid container spacing={2}>
          <Grid item xs={6}>
            <PerformanceTile
              title="Connections"
              value={`${stats.activeConnections}`}
              caption={
                stats.maxConnections > 0
                  ? `active of ${stats.maxConnections} max`
                  : 'active backends'
              }
              info={
                <Box sx={{ maxWidth: 240 }}>
                  <Typography variant="caption" sx={{ display: 'block' }}>
                    Client backend connections, excluding replication connections and the metrics
                    exporter&apos;s own probe connection.
                  </Typography>
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      mt: 1,
                      fontFamily: 'monospace',
                      fontSize: 11,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    [cnpg_backends_total]
                  </Box>
                </Box>
              }
              history={history.connections}
            />
          </Grid>
          <Grid item xs={6}>
            <PerformanceTile
              title="Cache Hit"
              value={`${stats.cacheHit.toFixed(1)}%`}
              caption="of reads from cache"
              info={
                <Box sx={{ maxWidth: 240 }}>
                  <Typography variant="caption" sx={{ display: 'block' }}>
                    Share of block reads served from shared buffers.
                  </Typography>
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      mt: 1,
                      fontFamily: 'monospace',
                      fontSize: 11,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    [cnpg_pg_stat_database_blks_hit, cnpg_pg_stat_database_blks_read]
                  </Box>
                </Box>
              }
              history={history.cacheHit}
            />
          </Grid>
          <Grid item xs={6}>
            <PerformanceTile
              title="Repl. Lag"
              value={formatBytes(stats.lagBytes)}
              caption="max WAL replay lag"
              info={
                <Box sx={{ maxWidth: 240 }}>
                  <Typography variant="caption" sx={{ display: 'block' }}>
                    Maximum difference, in bytes, between the current WAL location and the WAL
                    location replayed by a standby.
                  </Typography>
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      mt: 1,
                      fontFamily: 'monospace',
                      fontSize: 11,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    [cnpg_pg_stat_replication_replay_diff_bytes]
                  </Box>
                </Box>
              }
              history={history.lag}
            />
          </Grid>
          <Grid item xs={6}>
            <PerformanceTile
              title="DB Size"
              value={formatBytes(stats.dbSize)}
              caption="across all databases"
              info={
                <Box sx={{ maxWidth: 240 }}>
                  <Typography variant="caption" sx={{ display: 'block' }}>
                    Combined on-disk size of every database in the instance.
                  </Typography>
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      mt: 1,
                      fontFamily: 'monospace',
                      fontSize: 11,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    [cnpg_pg_database_size_bytes]
                  </Box>
                </Box>
              }
              history={history.size}
            />
          </Grid>
        </Grid>
      ) : (
        <Typography variant="body2" color="text.secondary">
          No metrics reported yet.
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
        Live from primary {primaryPod?.getName() ?? '-'} exporter (:9187).
      </Typography>
    </SectionBox>
  );
}

function BackupStatusCard({ cluster }: { cluster: Cluster }) {
  const history = useHistory();
  const [backups] = Backup.useList({ namespace: cluster.getNamespace() });
  const [scheduled] = ScheduledBackup.useList({ namespace: cluster.getNamespace() });

  const clusterBackups = useMemo(
    () => (backups ?? []).filter(b => b.clusterName === cluster.getName()),
    [backups, cluster]
  );
  const completed = useMemo(
    () =>
      clusterBackups
        .filter(b => b.phase === 'completed' && b.stoppedAt)
        .sort((a, b) => (b.stoppedAt ?? '').localeCompare(a.stoppedAt ?? '')),
    [clusterBackups]
  );
  const lastSuccessful = completed[0];
  const clusterSchedules = useMemo(
    () => (scheduled ?? []).filter(s => s.clusterName === cluster.getName() && !s.suspend),
    [scheduled, cluster]
  );
  const nextScheduled = useMemo(
    () =>
      clusterSchedules
        .filter(s => s.nextScheduleTime)
        .sort((a, b) => (a.nextScheduleTime ?? '').localeCompare(b.nextScheduleTime ?? ''))[0],
    [clusterSchedules]
  );
  const backupLocation =
    cluster.spec.plugins?.find(p => p.parameters?.barmanObjectName)?.parameters?.barmanObjectName ??
    cluster.spec.backup?.volumeSnapshot?.className ??
    '-';

  const backupStatus = cluster.backupStatus;

  return (
    <SectionBox
      title={
        <SectionHeader
          headerStyle="subsection"
          title={
            <>
              <Box component="span" sx={{ display: 'inline-flex', verticalAlign: 'middle', mr: 1 }}>
                {cluster.backupStatus && <StatusIcon status={cluster.backupStatus} />}
              </Box>
              Backup Health
            </>
          }
        />
      }
    >
      <InfoTable
        rows={[
          {
            name: 'Last successful backup',
            value: lastSuccessful?.stoppedAt ? localeDate(lastSuccessful.stoppedAt) : 'None yet',
          },
          {
            name: 'Next scheduled backup',
            value: nextScheduled?.nextScheduleTime
              ? localeDate(nextScheduled.nextScheduleTime)
              : 'Not scheduled',
          },
          { name: 'Backup location', value: backupLocation },
        ]}
      />
      {backupStatus?.severity === 'error' && (
        <Typography variant="caption" color="error" sx={{ display: 'block', mt: 1 }}>
          {backupStatus.description}
        </Typography>
      )}
      <Box sx={{ mt: 2 }}>
        <Button
          variant="outlined"
          size="small"
          startIcon={<Icon icon="mdi:backup-restore" />}
          onClick={() =>
            history.push(
              `${createRouteURL(
                'CNPG Backups'
              )}?cluster=${cluster.getName()}&namespace=${cluster.getNamespace()}`
            )
          }
        >
          View Backups
        </Button>
      </Box>
    </SectionBox>
  );
}

function ClusterInfoCard({ cluster }: { cluster: Cluster }) {
  const labels = cluster.jsonData.metadata?.labels ?? {};
  const annotations = cluster.jsonData.metadata?.annotations ?? {};
  const synchronous = cluster.spec.postgresql?.synchronous;

  // Name, namespace, creation date, primary, instances and storage are already in the page
  // header and summary strip, so they aren't repeated here.
  const rows: { name: ReactNode; value: ReactNode }[] = [
    {
      name: 'Labels',
      value:
        Object.keys(labels).length > 0
          ? Object.entries(labels)
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ')
          : '-',
    },
    {
      name: 'Annotations',
      value:
        Object.keys(annotations).length > 0
          ? Object.entries(annotations)
              .slice(0, 3)
              .map(([k]) => k)
              .join(', ') + (Object.keys(annotations).length > 3 ? '…' : '')
          : '-',
    },
    { name: 'PostgreSQL Image', value: cluster.image ?? cluster.spec.imageName ?? '-' },
    {
      name: 'Image Catalog',
      value: cluster.imageCatalogRef
        ? `${cluster.imageCatalogRef.kind}/${cluster.imageCatalogRef.name} (major ${cluster.imageCatalogRef.major})`
        : '-',
    },
    {
      name: 'Synchronous Replication',
      value: cluster.hasSynchronousReplication
        ? `On (${cluster.syncReplicasRequired} required, method ${synchronous?.method ?? '-'})`
        : cluster.instances > 1
        ? 'Off — multiple instances without synchronous replication risk data loss on failover'
        : 'N/A (single instance)',
    },
  ];
  return (
    <SectionBox title="Cluster Information">
      <InfoTable rows={rows} />
    </SectionBox>
  );
}

// Renders its own Grid item, so a cluster without quorum leaves no empty cell on the Overview.
function FailoverQuorumCard({
  quorum,
  cardRef,
}: {
  quorum: FailoverQuorum;
  cardRef: Ref<HTMLDivElement>;
}) {
  const standbyNames = quorum.standbyNames;

  return (
    <Grid item xs={12} md={6} ref={cardRef}>
      <SectionBox title="Failover Quorum">
        <InfoTable
          rows={[
            { name: 'Method', value: quorum.method ?? '-' },
            { name: 'Sync Standbys Required', value: quorum.standbyNumber ?? '-' },
            { name: 'Reporting Primary', value: quorum.primary ?? '-' },
            {
              name: 'Candidate Standbys',
              value: standbyNames.length > 0 ? standbyNames.join(', ') : '-',
            },
          ]}
        />
      </SectionBox>
    </Grid>
  );
}

function RecentEventsCard({ cluster, onViewAll }: { cluster: Cluster; onViewAll?: () => void }) {
  const [events] = Event.useList({
    namespace: cluster.getNamespace(),
  });

  const rows = useMemo(() => {
    const prefix = `${cluster.getName()}-`;
    const relevant = (events ?? []).filter(event => {
      const involvedName = event.jsonData.involvedObject?.name ?? event.involvedObject?.name ?? '';
      return involvedName === cluster.getName() || involvedName.startsWith(prefix);
    });
    const eventTime = (event: KubeEvent) =>
      event.jsonData.lastTimestamp ??
      event.jsonData.eventTime ??
      event.lastOccurrence ??
      event.metadata.creationTimestamp ??
      '';
    return relevant.sort((a, b) => eventTime(b).localeCompare(eventTime(a))).slice(0, 5);
  }, [events, cluster]);

  return (
    <SectionBox title="Recent Events">
      <SimpleTable
        columns={[
          {
            label: 'Time',
            getter: (event: KubeEvent) =>
              localeDate(
                event.jsonData.lastTimestamp ??
                  event.jsonData.eventTime ??
                  event.lastOccurrence ??
                  event.metadata.creationTimestamp ??
                  ''
              ),
          },
          {
            label: 'Type',
            getter: (event: KubeEvent) => (
              <StatusLabel
                status={
                  event.type === 'Warning' ? 'warning' : event.type === 'Normal' ? 'success' : ''
                }
              >
                {event.type}
              </StatusLabel>
            ),
          },
          { label: 'Reason', getter: (event: KubeEvent) => event.reason },
          {
            label: 'Message',
            getter: (event: KubeEvent) => (
              <span title={event.message}>
                {event.message.length > 80 ? `${event.message.slice(0, 80)}…` : event.message}
              </span>
            ),
          },
        ]}
        data={rows}
        emptyMessage="No events yet"
      />
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
        <Typography variant="caption" color="text.secondary">
          Showing {rows.length} of {(events ?? []).length} events
        </Typography>
        {onViewAll && (
          <Button size="small" onClick={onViewAll}>
            View all events →
          </Button>
        )}
      </Box>
    </SectionBox>
  );
}

function OverviewTab({
  cluster,
  quorum,
  showQuorum,
  onQuorumShown,
}: {
  cluster: Cluster;
  quorum: FailoverQuorum | null;
  showQuorum: boolean;
  onQuorumShown: () => void;
}) {
  const quorumCardRef = useRef<HTMLDivElement>(null);

  // An effect rather than scrolling on click: the click may come from another tab, in which case
  // the card only exists once this tab has mounted.
  useEffect(() => {
    if (showQuorum) {
      // A scroll rather than an anchor: the URL hash belongs to Headlamp's router.
      quorumCardRef.current?.scrollIntoView({ behavior: 'smooth' });
      onQuorumShown();
    }
  }, [showQuorum, onQuorumShown]);

  return (
    <Grid container spacing={2}>
      <Grid item xs={12} md={6}>
        <ClusterTopology cluster={cluster} />
      </Grid>
      <Grid item xs={12} md={6}>
        <PerformanceOverview cluster={cluster} />
      </Grid>
      <Grid item xs={12} md={6}>
        <ClusterInfoCard cluster={cluster} />
      </Grid>
      <Grid item xs={12} md={6}>
        <BackupStatusCard cluster={cluster} />
      </Grid>
      {quorum && <FailoverQuorumCard quorum={quorum} cardRef={quorumCardRef} />}
    </Grid>
  );
}

function MetricTile({ result, metric }: { result: PodMetricsResult; metric: PostgresMetric }) {
  const value = result.series ? metric.compute(result.series) : '';

  return (
    <Box
      sx={{
        position: 'relative',
        width: 140,
        height: 140,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        p: 1,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        textAlign: 'center',
      }}
    >
      <Tooltip
        title={
          <Box sx={{ maxWidth: 240 }}>
            <Typography variant="caption" sx={{ display: 'block' }}>
              {metric.description}
            </Typography>
            <Box
              component="pre"
              sx={{ m: 0, mt: 1, fontFamily: 'monospace', fontSize: 11, whiteSpace: 'pre-wrap' }}
            >
              [{metric.metricNames.join(', ')}]
            </Box>
          </Box>
        }
      >
        <span style={{ position: 'absolute', top: 4, right: 4, display: 'flex' }}>
          <Icon icon="mdi:information-outline" width={14} height={14} />
        </span>
      </Tooltip>
      {result.loading ? (
        <Typography variant="body2" color="text.secondary">
          Loading…
        </Typography>
      ) : result.error ? (
        <Tooltip title={result.error}>
          <span>
            <StatusLabel status="error">Error</StatusLabel>
          </span>
        </Tooltip>
      ) : (
        <Typography variant="h6" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>
          {value || '0'}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary">
        {metric.label}
        {metric.primaryOnly && ' (primary)'}
      </Typography>
    </Box>
  );
}

function MetricAccordion({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <Accordion
      variant="outlined"
      defaultExpanded
      disableGutters
      sx={{ mb: 2, '&:last-child': { mb: 0 }, borderRadius: 1, '&::before': { display: 'none' } }}
    >
      <AccordionSummary expandIcon={<Icon icon="mdi:chevron-down" />}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          {title}
          {subtitle && (
            <Typography
              component="span"
              variant="caption"
              color="text.secondary"
              sx={{ ml: 1, fontWeight: 400 }}
            >
              ({subtitle})
            </Typography>
          )}
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {children}
      </AccordionDetails>
    </Accordion>
  );
}

function MetricTileGrid({
  metrics,
  result,
}: {
  metrics: [string, PostgresMetric][];
  result: PodMetricsResult;
}) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
      {metrics.map(([id, metric]) => (
        <MetricTile key={id} result={result} metric={metric} />
      ))}
    </Box>
  );
}

function StandbysTable({ series }: { series: PrometheusSeries | null }) {
  const rows = series
    ? [
        ...groupSeriesByLabel(
          series,
          [
            'cnpg_pg_stat_replication_write_diff_bytes',
            'cnpg_pg_stat_replication_flush_diff_bytes',
            'cnpg_pg_stat_replication_replay_diff_bytes',
            'cnpg_pg_stat_replication_backend_start',
          ],
          'application_name'
        ).entries(),
      ]
    : [];
  if (rows.length === 0) {
    return null;
  }

  return (
    <SimpleTable
      columns={[
        { label: 'Standby', getter: ([name]: [string, unknown]) => name },
        {
          label: 'Write Lag',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            formatBytes(row.values['cnpg_pg_stat_replication_write_diff_bytes'] ?? 0),
        },
        {
          label: 'Flush Lag',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            formatBytes(row.values['cnpg_pg_stat_replication_flush_diff_bytes'] ?? 0),
        },
        {
          label: 'Replay Lag',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            formatBytes(row.values['cnpg_pg_stat_replication_replay_diff_bytes'] ?? 0),
        },
        {
          label: 'Connected For',
          getter: ([, row]: [string, { values: Record<string, number> }]) => {
            const start = row.values['cnpg_pg_stat_replication_backend_start'];
            return start ? formatDuration(Date.now() - start * 1000, { format: 'brief' }) : '-';
          },
        },
      ]}
      data={rows}
    />
  );
}

function ReplicationSlotsTable({ series }: { series: PrometheusSeries | null }) {
  const rows = series
    ? [
        ...groupSeriesByLabel(
          series,
          ['cnpg_pg_replication_slots_active', 'cnpg_pg_replication_slots_pg_wal_lsn_diff'],
          'slot_name'
        ).entries(),
      ]
    : [];
  if (rows.length === 0) {
    return null;
  }

  return (
    <SimpleTable
      columns={[
        { label: 'Slot Name', getter: ([name]: [string, unknown]) => name },
        {
          label: 'Type',
          getter: ([, row]: [string, { labels: Record<string, string> }]) =>
            row.labels.slot_type ?? '-',
        },
        {
          label: 'Active',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            row.values['cnpg_pg_replication_slots_active'] ? 'Yes' : 'No',
        },
        {
          label: 'Lag',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            formatBytes(row.values['cnpg_pg_replication_slots_pg_wal_lsn_diff'] ?? 0),
        },
      ]}
      data={rows}
    />
  );
}

// datname="" is an aggregate/shared-catalog row, not a real database; template0 is frozen and
// never connectable — neither belongs in a per-database table.
const NON_DATABASE_DATNAMES = new Set(['', 'template0']);

function DatabaseHealthTable({ series }: { series: PrometheusSeries | null }) {
  const rows = series
    ? [
        ...groupSeriesByLabel(
          series,
          [
            'cnpg_pg_database_xid_age',
            'cnpg_pg_database_mxid_age',
            'cnpg_pg_stat_database_xact_commit',
            'cnpg_pg_stat_database_xact_rollback',
            'cnpg_pg_stat_database_temp_files',
            'cnpg_pg_stat_database_temp_bytes',
          ],
          'datname'
        ).entries(),
      ].filter(([name]) => !NON_DATABASE_DATNAMES.has(name))
    : [];
  if (rows.length === 0) {
    return null;
  }

  return (
    <SimpleTable
      columns={[
        { label: 'Database', getter: ([name]: [string, unknown]) => name },
        {
          label: 'Transaction ID Age',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            String(row.values['cnpg_pg_database_xid_age'] ?? 0),
        },
        {
          label: 'Multixact ID Age',
          getter: ([, row]: [string, { values: Record<string, number> }]) =>
            String(row.values['cnpg_pg_database_mxid_age'] ?? 0),
        },
        {
          label: 'Rollback Ratio (%)',
          getter: ([, row]: [string, { values: Record<string, number> }]) => {
            const commit = row.values['cnpg_pg_stat_database_xact_commit'] ?? 0;
            const rollback = row.values['cnpg_pg_stat_database_xact_rollback'] ?? 0;
            return commit + rollback === 0
              ? '0'
              : ((rollback * 100) / (commit + rollback)).toFixed(2);
          },
        },
        {
          label: 'Temp File Spill',
          getter: ([, row]: [string, { values: Record<string, number> }]) => {
            const files = row.values['cnpg_pg_stat_database_temp_files'] ?? 0;
            const bytes = row.values['cnpg_pg_stat_database_temp_bytes'] ?? 0;
            return files === 0 ? '0 files' : `${files} files (${formatBytes(bytes)})`;
          },
        },
        {
          label: 'Extension Updates',
          getter: ([name]: [string, unknown]) => {
            const extensions = extensionsWithUpdate(series!, name);
            return extensions.length === 0 ? 'Up to date' : extensions.join(', ');
          },
        },
      ]}
      data={rows}
    />
  );
}

function StatusStrip({ series }: { series: PrometheusSeries | null }) {
  if (!series) {
    return null;
  }

  const nodesUsed = scalarMetric(series, 'cnpg_collector_nodes_used');
  const fenced = scalarMetric(series, 'cnpg_collector_fencing_on') === 1;
  const switchoverRequired =
    scalarMetric(series, 'cnpg_collector_manual_switchover_required') === 1;
  const extensionUpdates = sumMetric(series, 'cnpg_pg_extensions_update_available');

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 2 }}>
      {nodesUsed > 0 && (
        <Typography variant="caption" color="text.secondary">
          Instances spread across {nodesUsed} node{nodesUsed === 1 ? '' : 's'}
        </Typography>
      )}
      {fenced && <Chip size="small" color="error" label="Instance Fenced" />}
      {switchoverRequired && (
        <Chip size="small" color="warning" label="Manual Switchover Required" />
      )}
      {extensionUpdates > 0 && (
        <Chip
          size="small"
          color="info"
          label={`${extensionUpdates} extension update${
            extensionUpdates === 1 ? '' : 's'
          } available`}
        />
      )}
    </Box>
  );
}

function MetricsSection({ cluster }: { cluster: Cluster }) {
  const [pods] = K8s.ResourceClasses.Pod.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()},cnpg.io/podRole=instance`,
  });
  const [selectedInstance, setSelectedInstance] = useState(cluster.currentPrimary ?? '');
  const [refreshSeconds, setRefreshSeconds] = useState(0);

  const primaryPod = pods?.find(pod => pod.getName() === cluster.currentPrimary) ?? null;
  const selectedPod = pods?.find(pod => pod.getName() === selectedInstance) ?? primaryPod;

  // Hooks must run unconditionally, before the currentPrimary bootstrapping check below.
  const primaryResult = usePodMetrics(primaryPod, refreshSeconds);
  const selectedIsPrimary = selectedPod?.getName() === primaryPod?.getName();
  const selectedResultOwn = usePodMetrics(selectedIsPrimary ? null : selectedPod, refreshSeconds);
  const selectedResult = selectedIsPrimary ? primaryResult : selectedResultOwn;

  if (!cluster.currentPrimary) {
    return null;
  }

  const instanceOptions = sortByName(pods).sort((a, b) =>
    a.getName() === cluster.currentPrimary ? -1 : b.getName() === cluster.currentPrimary ? 1 : 0
  );
  const metricsByCategory = new Map(groupMetricsByCategory(POSTGRES_METRICS));

  const selectedSubtitle = selectedPod
    ? `${selectedPod.getName()} - ${selectedPod.metadata.labels?.['cnpg.io/instanceRole'] ?? '-'}`
    : undefined;

  return (
    <SectionBox
      title="Live Metrics"
      headerProps={{
        actions: [
          <Select
            key="refresh-interval"
            size="small"
            value={refreshSeconds}
            onChange={e => setRefreshSeconds(Number(e.target.value))}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value={0}>Auto refresh: Off</MenuItem>
            <MenuItem value={15}>Refresh every 15s</MenuItem>
            <MenuItem value={30}>Refresh every 30s</MenuItem>
            <MenuItem value={60}>Refresh every 60s</MenuItem>
          </Select>,
        ],
      }}
    >
      <StatusStrip series={primaryResult.series} />

      <MetricAccordion title={CNPG_REPLICATION}>
        <MetricTileGrid
          metrics={metricsByCategory.get(CNPG_REPLICATION) ?? []}
          result={primaryResult}
        />
        <StandbysTable series={primaryResult.series} />
        <ReplicationSlotsTable series={primaryResult.series} />
      </MetricAccordion>

      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
        <Select
          size="small"
          value={selectedInstance}
          onChange={e => setSelectedInstance(e.target.value)}
          sx={{ minWidth: 220 }}
        >
          {instanceOptions.map(pod => (
            <MenuItem key={pod.getName()} value={pod.getName()}>
              {pod.getName()} ({pod.metadata.labels?.['cnpg.io/instanceRole'] ?? '-'})
            </MenuItem>
          ))}
        </Select>
      </Box>

      <MetricAccordion title={GENERAL_HEALTH} subtitle={selectedSubtitle}>
        <MetricTileGrid
          metrics={metricsByCategory.get(GENERAL_HEALTH) ?? []}
          result={selectedResult}
        />
      </MetricAccordion>

      <MetricAccordion title={CHECKPOINTING} subtitle={selectedSubtitle}>
        <MetricTileGrid
          metrics={metricsByCategory.get(CHECKPOINTING) ?? []}
          result={selectedResult}
        />
      </MetricAccordion>

      <MetricAccordion title="Database Health" subtitle={selectedSubtitle}>
        <DatabaseHealthTable series={selectedResult.series} />
      </MetricAccordion>
    </SectionBox>
  );
}

function InstancesSection({ cluster }: { cluster: Cluster }) {
  // cnpg.io/podRole=instance excludes the transient initdb/join/full-recovery bootstrap job pods
  // (see JobsSection), which also carry the cnpg.io/cluster label but aren't instances.
  const [pods] = K8s.ResourceClasses.Pod.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()},cnpg.io/podRole=instance`,
  });

  return (
    <SectionBox title="Instances">
      <SimpleTable
        columns={[
          {
            label: 'Name',
            getter: (pod: Pod) => <ResourceLink resource={pod} />,
          },
          {
            label: 'Role',
            getter: (pod: Pod) => <InstanceRoleLabel pod={pod} />,
          },
          {
            label: 'Status',
            getter: (pod: Pod) => <PodStatusLabel pod={pod} />,
          },
          {
            label: 'Timeline',
            getter: (pod: Pod) =>
              cluster.getInstanceReportedState(pod.getName())?.timeLineID ?? '-',
          },
          {
            label: 'Node',
            getter: (pod: Pod) => pod.spec.nodeName,
          },
          {
            label: 'QoS',
            getter: (pod: Pod) => pod.status.qosClass ?? '-',
          },
          {
            label: 'Actions',
            getter: (pod: Pod) => <InstanceActions cluster={cluster} pod={pod} />,
            // Every column defaults to 1fr, so Actions was as wide as Node or QoS despite
            // holding only three icons. max-content shrink-wraps it to the buttons instead.
            gridTemplate: 'max-content',
          },
        ]}
        data={sortByName(pods)}
      />
    </SectionBox>
  );
}

function JobsSection({ cluster }: { cluster: Cluster }) {
  // cnpg.io/jobRole (initdb, join, full-recovery, ...) identifies the transient bootstrap job
  // pods CNPG creates alongside instances — they carry cnpg.io/cluster too but not podRole.
  const [pods] = K8s.ResourceClasses.Pod.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()},cnpg.io/jobRole`,
  });

  // Hide the section once we know there are no bootstrap jobs, rather than showing an empty
  // table — but keep rendering (with a loading state) while pods is still null.
  if (pods && pods.length === 0) {
    return null;
  }

  return (
    <SectionBox title="Jobs">
      <SimpleTable
        columns={[
          {
            label: 'Name',
            getter: (pod: Pod) => <ResourceLink resource={pod} />,
          },
          {
            label: 'Job Role',
            getter: (pod: Pod) => pod.metadata.labels?.['cnpg.io/jobRole'] ?? '-',
          },
          {
            label: 'Phase',
            getter: (pod: Pod) => <PodPhaseLabel pod={pod} />,
          },
          {
            label: 'Node',
            getter: (pod: Pod) => pod.spec.nodeName,
          },
          {
            label: 'Actions',
            getter: (pod: Pod) => <JobActions pod={pod} />,
          },
        ]}
        data={sortByName(pods)}
        emptyMessage="No bootstrap jobs running"
      />
    </SectionBox>
  );
}

function PvcPhaseLabel({ pvc }: { pvc: Pvc }) {
  const phase = pvc.status?.phase;
  switch (phase) {
    case 'Bound':
      return <StatusLabel status="success">{phase}</StatusLabel>;
    case 'Lost':
      return <StatusLabel status="error">{phase}</StatusLabel>;
    case 'Pending':
      return <StatusLabel status="warning">{phase}</StatusLabel>;
    default:
      return <StatusLabel status="">{phase}</StatusLabel>;
  }
}

function PvcsSection({ cluster }: { cluster: Cluster }) {
  // Every instance can have more than one PVC (PG_DATA, PG_WAL, and optionally per-tablespace
  // volumes), each labeled with which instance and role it belongs to.
  const [pvcs] = K8s.ResourceClasses.PersistentVolumeClaim.useList({
    namespace: cluster.getNamespace(),
    labelSelector: `cnpg.io/cluster=${cluster.getName()}`,
  });

  return (
    <SectionBox title="Storage">
      <SimpleTable
        columns={[
          {
            label: 'Name',
            getter: (pvc: Pvc) => <ResourceLink resource={pvc} />,
          },
          {
            label: 'Instance',
            getter: (pvc: Pvc) => pvc.metadata.labels?.['cnpg.io/instanceName'] ?? '-',
          },
          {
            label: 'Role',
            getter: (pvc: Pvc) => pvc.metadata.labels?.['cnpg.io/pvcRole'] ?? '-',
          },
          {
            label: 'Status',
            getter: (pvc: Pvc) => <PvcPhaseLabel pvc={pvc} />,
          },
          {
            label: 'Capacity',
            getter: (pvc: Pvc) =>
              pvc.status?.capacity?.storage ?? pvc.spec?.resources?.requests?.storage ?? '-',
          },
          {
            label: 'Storage Class',
            getter: (pvc: Pvc) => pvc.spec?.storageClassName ?? '-',
          },
        ]}
        data={sortByName(pvcs)}
      />
    </SectionBox>
  );
}

function PoolersSection({ cluster }: { cluster: Cluster }) {
  // Poolers reference their cluster by spec.cluster.name rather than a label, so we fetch
  // every Pooler in the namespace and filter client-side instead of using a labelSelector.
  const [allPoolers] = Pooler.useList({ namespace: cluster.getNamespace() });
  const poolers = allPoolers?.filter(pooler => pooler.clusterName === cluster.getName());

  if (poolers && poolers.length === 0) {
    return null;
  }

  return (
    <SectionBox title="Poolers">
      <SimpleTable
        columns={[
          {
            label: 'Name',
            // ResourceLink defaults its route lookup to resource.kind ('Pooler'), but our route
            // is registered as 'CNPG Pooler' (see index.tsx) to dodge a naming collision —
            // so the default lookup fails silently and needs this explicit override. Pod/PVC
            // links elsewhere in this file don't need it since those are core Headlamp types
            // whose routes are already registered under their bare kind name.
            getter: (pooler: Pooler) => <ResourceLink resource={pooler} routeName="CNPG Pooler" />,
          },
          {
            label: 'Type',
            getter: (pooler: Pooler) => pooler.type,
          },
          {
            label: 'Pool Mode',
            getter: (pooler: Pooler) => pooler.poolMode ?? '-',
          },
          {
            label: 'Instances',
            getter: (pooler: Pooler) => pooler.instances,
          },
          {
            label: 'Status',
            getter: (pooler: Pooler) => <PoolerStatusLabel pooler={pooler} />,
          },
        ]}
        data={sortByName(poolers)}
      />
    </SectionBox>
  );
}

function InstancesTab({ cluster }: { cluster: Cluster }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <InstancesSection cluster={cluster} />
      <JobsSection cluster={cluster} />
      <PoolersSection cluster={cluster} />
    </Box>
  );
}

function BackupsTab({ cluster }: { cluster: Cluster }) {
  const [backups] = Backup.useList({ namespace: cluster.getNamespace() });
  const [scheduled] = ScheduledBackup.useList({ namespace: cluster.getNamespace() });

  const clusterBackups = useMemo(
    () =>
      sortByName((backups ?? []).filter(b => b.clusterName === cluster.getName())).sort((a, b) =>
        (b.jsonData.metadata?.creationTimestamp ?? '').localeCompare(
          a.jsonData.metadata?.creationTimestamp ?? ''
        )
      ),
    [backups, cluster]
  );
  const clusterSchedules = useMemo(
    () => sortByName((scheduled ?? []).filter(s => s.clusterName === cluster.getName())),
    [scheduled, cluster]
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <SectionBox title="Backups">
        {cluster.volumeSnapshotClassName && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Volume snapshot class: <strong>{cluster.volumeSnapshotClassName}</strong>
          </Typography>
        )}
        <SimpleTable
          columns={[
            { label: 'Name', getter: (backup: Backup) => backup.getName() },
            {
              label: 'Phase',
              getter: (backup: Backup) => <BackupPhaseLabel backup={backup} />,
            },
            { label: 'Method', getter: (backup: Backup) => backup.method },
            {
              label: 'Started',
              getter: (backup: Backup) => (backup.startedAt ? localeDate(backup.startedAt) : '-'),
            },
            {
              label: 'Completed',
              getter: (backup: Backup) => (backup.stoppedAt ? localeDate(backup.stoppedAt) : '-'),
            },
            { label: 'Error', getter: (backup: Backup) => backup.error ?? '-' },
          ]}
          data={clusterBackups}
          emptyMessage="No backups for this cluster yet"
        />
      </SectionBox>
      <SectionBox title="Scheduled Backups">
        <SimpleTable
          columns={[
            { label: 'Name', getter: (item: ScheduledBackup) => item.getName() },
            {
              label: 'Schedule',
              getter: (item: ScheduledBackup) => (
                <ScheduledBackupScheduleLabel schedule={item.schedule} />
              ),
            },
            {
              label: 'Status',
              getter: (item: ScheduledBackup) => (
                <ScheduledBackupSuspendLabel scheduledBackup={item} />
              ),
            },
            {
              label: 'Last Run',
              getter: (item: ScheduledBackup) =>
                item.lastScheduleTime ? localeDate(item.lastScheduleTime) : '-',
            },
            {
              label: 'Next Run',
              getter: (item: ScheduledBackup) =>
                item.nextScheduleTime ? localeDate(item.nextScheduleTime) : '-',
            },
          ]}
          data={clusterSchedules}
          emptyMessage="No scheduled backups for this cluster"
        />
      </SectionBox>
    </Box>
  );
}

function ConfigurationTab({ cluster }: { cluster: Cluster }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PostgresqlConfigSection cluster={cluster} />
    </Box>
  );
}

// ActionButton doesn't accept a bare `disabled` prop (only `iconButtonProps.disabled`), so this
// can't reuse AuthDisabledButton — the permission check is wired in directly instead, following
// the same allowed-until-checked default as switchover.tsx.
function TakeBackupAction({ cluster }: { cluster: Cluster }) {
  const [allowed, setAllowed] = useState(true);
  const button = (
    <ActionButton
      description="Take Backup"
      icon="mdi:cloud-upload-outline"
      onClick={() => launchBackupCreate(cluster)}
      iconButtonProps={{ disabled: !allowed }}
    />
  );
  return (
    <>
      <AuthVisible
        item={Backup}
        authVerb="create"
        namespace={cluster.getNamespace()}
        onAuthResult={({ allowed: result }) => setAllowed(result)}
      >
        {null}
      </AuthVisible>
      {allowed ? (
        button
      ) : (
        <Tooltip title="You don't have permission to create Backups.">
          <span>{button}</span>
        </Tooltip>
      )}
    </>
  );
}

function ClusterHeaderActions({ cluster }: { cluster: Cluster }) {
  const history = useHistory();
  return (
    <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexWrap: 'wrap' }}>
      <ActionButton
        description="Connect"
        icon="mdi:power-plug-outline"
        onClick={() => launchConnectActivity(cluster)}
      />
      <ActionButton
        description="View Databases"
        icon="mdi:database-outline"
        onClick={() =>
          history.push(
            `${createRouteURL(
              'CNPG Databases'
            )}?cluster=${cluster.getName()}&namespace=${cluster.getNamespace()}`
          )
        }
      />
      <ActionButton
        description="View Roles"
        icon="mdi:account-key-outline"
        onClick={() =>
          history.push(
            `${createRouteURL(
              'CNPG Database Roles'
            )}?cluster=${cluster.getName()}&namespace=${cluster.getNamespace()}`
          )
        }
      />
      <TakeBackupAction cluster={cluster} />
      <ActionButton
        description="View Scheduled Backups"
        icon="mdi:calendar-clock"
        onClick={() =>
          history.push(
            `${createRouteURL(
              'CNPG Scheduled Backups'
            )}?cluster=${cluster.getName()}&namespace=${cluster.getNamespace()}`
          )
        }
      />
      <ActionButton
        description="View Publications"
        icon="mdi:upload-network-outline"
        onClick={() =>
          history.push(
            `${createRouteURL(
              'CNPG Publications'
            )}?cluster=${cluster.getName()}&namespace=${cluster.getNamespace()}`
          )
        }
      />
      <ActionButton
        description="View Subscriptions"
        icon="mdi:download-network-outline"
        onClick={() =>
          history.push(
            `${createRouteURL(
              'CNPG Subscriptions'
            )}?cluster=${cluster.getName()}&namespace=${cluster.getNamespace()}`
          )
        }
      />
      <ForkClusterAction cluster={cluster} />
      <EditButton item={cluster} />
      <DeleteButton item={cluster} />
      <ScaleAction cluster={cluster} />
      <HibernateDetailAction cluster={cluster} />
    </Box>
  );
}

export function ClusterDetail() {
  const { name, namespace } = useParams<{ name: string; namespace: string }>();
  return <ClusterDetailView name={name} namespace={namespace} />;
}

/** Props instead of route params, so the map's side panel can render it. */
export function ClusterDetailView({
  name,
  namespace,
  kubeContext,
  embedded = false,
}: {
  name: string;
  namespace: string;
  kubeContext?: string;
  embedded?: boolean;
}) {
  const selectedCluster = K8s.useCluster();
  const [activeTab, setActiveTab] = useState(0);
  const clusterContext = kubeContext ?? selectedCluster ?? undefined;

  const [cluster, clusterError] = Cluster.useGet(name, namespace, {
    cluster: clusterContext,
  });
  // CNPG maintains at most one FailoverQuorum per Cluster, in the same namespace and under the
  // same name, and deletes it as soon as quorum-based failover is switched off. So a 404 here is
  // the ordinary "not enabled" case, not an error: the indicator and the card are simply left out.
  const [quorum] = FailoverQuorum.useGet(name, namespace, { cluster: clusterContext });
  const [showQuorum, setShowQuorum] = useState(false);
  const onQuorumShown = useCallback(() => setShowQuorum(false), []);

  if (clusterError) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="h6" color="error">
          Failed to load Cluster {namespace}/{name}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {String(clusterError)}
        </Typography>
      </Box>
    );
  }

  if (!cluster) {
    return <Loader title={`Loading Cluster ${namespace}/${name}`} />;
  }

  if (cluster.isHibernated) {
    if (embedded) {
      // A redirect would navigate away from the map.
      return (
        <Box sx={{ p: 2 }}>
          <Typography variant="h6">{cluster.getName()}</Typography>
          <Typography variant="body2" color="text.secondary">
            This cluster is hibernated: its instance pods are deleted and only the storage is
            retained. Rehydrate it from the Clusters list to resume.
          </Typography>
        </Box>
      );
    }
    // A hibernated cluster has no pods or meaningful status, so there is nothing for the detail
    // view to show — and rehydration lives on the cluster list anyway. Bounce there instead of
    // rendering empty tabs. (Unreachable in practice: the list doesn't link hibernated clusters
    // and Headlamp has no URL bar; this is just a backstop for stale links.)
    return <Redirect to={createRouteURL('CNPG Clusters')} />;
  }

  const created = cluster.jsonData.metadata?.creationTimestamp;

  return (
    <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <CnpgLogo size={36} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h5" sx={{ fontWeight: 800 }}>
                {cluster.getName()}
              </Typography>
            </Box>
            <Typography variant="caption" color="text.secondary">
              Namespace{' '}
              <Box component="span" sx={{ fontWeight: 700, color: 'text.primary' }}>
                {cluster.getNamespace()}
              </Box>
              <Box component="span" sx={{ mx: 1 }}>
                |
              </Box>
              Created {created ? formatCreatedDate(created) : `Age ${cluster.getAge()}`}
            </Typography>
          </Box>
        </Box>
        <ClusterHeaderActions cluster={cluster} />
      </Box>

      <SummaryStrip
        cluster={cluster}
        onShowQuorum={
          quorum
            ? () => {
                setActiveTab(0);
                setShowQuorum(true);
              }
            : undefined
        }
      />

      <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tabs value={activeTab} onChange={(_, value) => setActiveTab(value)} variant="scrollable">
          <Tab label="Overview" />
          <Tab label="Instances" />
          <Tab label="Live Metrics" />
          <Tab label="Logs" />
          <Tab
            label={
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                {cluster.backupStatus && <StatusIcon status={cluster.backupStatus} size={16} />}
                Backups
              </Box>
            }
          />
          <Tab label="Storage" />
          <Tab label="PG Configuration" />
          <Tab label="Events" />
        </Tabs>
      </Box>

      {activeTab === 0 && (
        <OverviewTab
          cluster={cluster}
          quorum={quorum}
          showQuorum={showQuorum}
          onQuorumShown={onQuorumShown}
        />
      )}
      {activeTab === 1 && <InstancesTab cluster={cluster} />}
      {activeTab === 2 && <MetricsSection cluster={cluster} />}
      {activeTab === 3 && <LogsTab cluster={cluster} />}
      {activeTab === 4 && <BackupsTab cluster={cluster} />}
      {activeTab === 5 && <PvcsSection cluster={cluster} />}
      {activeTab === 6 && <ConfigurationTab cluster={cluster} />}
      {activeTab === 7 && <RecentEventsCard cluster={cluster} />}
    </Box>
  );
}
