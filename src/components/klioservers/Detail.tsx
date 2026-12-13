import { K8s } from '@kinvolk/headlamp-plugin/lib';
import {
  DetailsGrid,
  ResourceLink,
  SectionBox,
  SimpleTable,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import Event from '@kinvolk/headlamp-plugin/lib/K8s/event';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useParams } from 'react-router-dom';
import { KlioServer } from '../../resources/klioServer';
import { PodStatusLabel } from '../common/podActions';
import { KlioServerBackupsSection } from './Backups';
import { pickServerPod } from './health';
import { KlioServerHealthLabel, Pod, useKlioServerPods } from './ServerHealth';

type KubeEvent = InstanceType<typeof Event>;

function eventTime(event: KubeEvent): string {
  return (
    event.jsonData.lastTimestamp ??
    event.jsonData.eventTime ??
    event.metadata.creationTimestamp ??
    ''
  );
}

function KlioServerHealthValue({ server }: { server: KlioServer }) {
  const { health } = useKlioServerPods(server);
  return (
    <Box>
      <KlioServerHealthLabel health={health} />
      {health.message && health.state !== 'ready' && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {health.message}
        </Typography>
      )}
    </Box>
  );
}

// Warnings Kubernetes recorded for the server pod. This is where the causes the pod status
// doesn't carry show up — most importantly FailedMount while a Secret the server mounts
// (e.g. one cert-manager hasn't issued yet) doesn't exist.
function PodWarnings({ pod }: { pod: Pod }) {
  const [events] = Event.useList({
    namespace: pod.getNamespace(),
    fieldSelector: `involvedObject.kind=Pod,involvedObject.name=${pod.getName()}`,
  });
  const warnings = (events ?? [])
    .filter(event => event.jsonData.type === 'Warning')
    .sort((a, b) => eventTime(b).localeCompare(eventTime(a)))
    .slice(0, 5);

  if (warnings.length === 0) {
    return null;
  }
  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="subtitle2">Recent warnings for {pod.getName()}</Typography>
      <SimpleTable
        columns={[
          { label: 'Reason', getter: (event: KubeEvent) => event.jsonData.reason ?? '-' },
          { label: 'Message', getter: (event: KubeEvent) => event.jsonData.message ?? '-' },
          { label: 'Count', getter: (event: KubeEvent) => event.jsonData.count ?? 1 },
        ]}
        data={warnings}
      />
    </Box>
  );
}

// The pod the operator runs the server in (StatefulSet `<name>-klio`, one replica).
function KlioServerPodSection({ server }: { server: KlioServer }) {
  const { pods } = useKlioServerPods(server);
  const current = pods ? pickServerPod(pods) : undefined;

  return (
    <SectionBox title="Server Pod">
      <SimpleTable
        columns={[
          { label: 'Name', getter: (pod: Pod) => <ResourceLink resource={pod} /> },
          { label: 'Status', getter: (pod: Pod) => <PodStatusLabel pod={pod} /> },
          {
            label: 'Restarts',
            getter: (pod: Pod) =>
              (pod.status.containerStatuses ?? []).reduce(
                (sum, c) => sum + (c.restartCount ?? 0),
                0
              ),
          },
          { label: 'Node', getter: (pod: Pod) => pod.spec?.nodeName ?? '-' },
        ]}
        data={pods ?? []}
      />
      {current && <PodWarnings pod={current} />}
    </SectionBox>
  );
}

type Pvc = InstanceType<typeof K8s.ResourceClasses.PersistentVolumeClaim>;

// The Klio operator labels every PVC it creates for a Server with
// klio.cnpg.io/klio-server=<server-name> (verified live: PVC
// klio-server-sample-klio-0 carries only that label, no ownerReferences),
// so a labelSelector is the reliable way to find them.
function KlioServerPvcsSection({ server }: { server: KlioServer }) {
  const [pvcs] = K8s.ResourceClasses.PersistentVolumeClaim.useList({
    namespace: server.getNamespace(),
    labelSelector: `klio.cnpg.io/klio-server=${server.getName()}`,
  });

  return (
    <SectionBox title="Persistent Volume Claims">
      <SimpleTable
        columns={[
          {
            label: 'Name',
            getter: (pvc: Pvc) => <ResourceLink resource={pvc} />,
          },
          {
            label: 'Phase',
            getter: (pvc: Pvc) => pvc.status?.phase ?? '-',
          },
          {
            label: 'Capacity',
            getter: (pvc: Pvc) =>
              pvc.status?.capacity?.storage ?? pvc.spec?.resources?.requests?.storage ?? '-',
          },
          {
            label: 'Access Modes',
            getter: (pvc: Pvc) => (pvc.spec?.accessModes ?? []).join(', ') || '-',
          },
          {
            label: 'Storage Class',
            getter: (pvc: Pvc) => pvc.spec?.storageClassName ?? '-',
          },
        ]}
        data={pvcs ?? []}
      />
    </SectionBox>
  );
}

export function KlioServerDetail() {
  const { name, namespace } = useParams<{ name: string; namespace: string }>();

  return (
    <DetailsGrid
      resourceType={KlioServer}
      name={name}
      namespace={namespace}
      extraInfo={item =>
        item && [
          {
            name: 'Status',
            value: <KlioServerHealthValue server={item} />,
          },
          {
            name: 'Mode',
            value: item.mode,
          },
          {
            name: 'Image',
            value: item.image,
          },
          {
            name: 'TLS Secret',
            value: item.tlsSecretName ?? '-',
          },
          {
            name: 'CA Secret',
            value: item.caSecretName ?? '-',
          },
          {
            name: 'Storage',
            value: item.storageSize,
          },
          {
            name: 'Tier 2 Bucket',
            value: item.s3BucketName,
          },
          {
            name: 'Tier 2 Endpoint',
            value: item.s3Endpoint,
          },
        ]
      }
      extraSections={item =>
        item && [
          {
            id: 'pod',
            section: <KlioServerPodSection server={item} />,
          },
          {
            id: 'backups',
            section: <KlioServerBackupsSection server={item} />,
          },
          {
            id: 'pvcs',
            section: <KlioServerPvcsSection server={item} />,
          },
        ]
      }
    />
  );
}
