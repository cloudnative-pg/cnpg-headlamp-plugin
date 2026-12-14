import { Icon } from '@iconify/react';
import { K8s } from '@kinvolk/headlamp-plugin/lib';
import Box from '@mui/material/Box';
import { keyframes } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import { useEffect, useState } from 'react';
import {
  describePosition,
  HeartbeatState,
  heartbeatState,
  LEASE_POSITION_ANNOTATION,
  parseLeasePosition,
} from '../../resources/primaryLease';

const beat = keyframes`
  0% { transform: scale(1); }
  15% { transform: scale(1.35); }
  30% { transform: scale(1); }
  45% { transform: scale(1.2); }
  60%, 100% { transform: scale(1); }
`;

const ICONS: Record<HeartbeatState | 'unreadable', string> = {
  waiting: 'mdi:heart-outline',
  beating: 'mdi:heart',
  silent: 'mdi:heart-off-outline',
  released: 'mdi:heart-off-outline',
  unreadable: 'mdi:heart-outline',
};

function HeartIcon({
  state,
  beats = 0,
  lines,
}: {
  state: keyof typeof ICONS;
  beats?: number;
  lines: string[];
}) {
  return (
    <Tooltip
      title={
        <>
          {lines.map(line => (
            <div key={line}>{line}</div>
          ))}
        </>
      }
    >
      <Box
        component="span"
        role="img"
        tabIndex={0}
        aria-label={`Primary heartbeat: ${state}`}
        data-state={state}
        sx={{
          display: 'inline-flex',
          color: state === 'beating' ? '#e53935' : 'text.disabled',
        }}
      >
        {/* A new key per renewal restarts the animation: one renewal, one beat. */}
        <Box
          key={beats}
          component="span"
          sx={{
            display: 'inline-flex',
            animation: state === 'beating' ? `${beat} 1s ease-in-out` : 'none',
            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }}
        >
          <Icon icon={ICONS[state]} width={18} height={18} />
        </Box>
      </Box>
    </Tooltip>
  );
}

/**
 * A heart that beats every time the primary lease of a Cluster is renewed.
 *
 * Renewals are detected as changes of `renewTime` and aged on the browser's monotonic clock: the
 * timestamp itself comes from the node's clock, which may be skewed from ours.
 */
export function PrimaryHeartbeat({
  name,
  namespace,
  cluster,
}: {
  name: string;
  namespace: string;
  cluster?: string;
}) {
  const [lease, error] = K8s.ResourceClasses.Lease.useGet(name, namespace, { cluster });
  const spec = lease?.jsonData.spec;
  const renewTime: string | undefined = spec?.renewTime;

  const [seen, setSeen] = useState<{ renewTime?: string; at: number; beats: number }>({
    at: 0,
    beats: 0,
  });
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    if (!renewTime) {
      return;
    }
    setSeen(previous => {
      if (previous.renewTime === renewTime) {
        return previous;
      }
      // The first value we read can be arbitrarily old, so it is not a beat.
      const beats = previous.renewTime === undefined ? 0 : previous.beats + 1;
      return { renewTime, at: performance.now(), beats };
    });
  }, [renewTime]);

  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!lease) {
    // A missing Lease is normal before CloudNativePG 1.30 and on a cluster still being created.
    if (error?.status !== 403) {
      return null;
    }
    return (
      <HeartIcon
        state="unreadable"
        lines={["You don't have permission to read the primary lease."]}
      />
    );
  }

  const holder: string | undefined = spec?.holderIdentity;
  const durationSeconds: number = spec?.leaseDurationSeconds ?? 0;
  const secondsUnchanged =
    seen.renewTime === undefined ? 0 : Math.max(0, Math.round((now - seen.at) / 1000));
  const state = heartbeatState({
    holder,
    durationSeconds,
    beats: seen.beats,
    secondsUnchanged,
  });
  const position = parseLeasePosition(
    lease.jsonData.metadata?.annotations?.[LEASE_POSITION_ANNOTATION]
  );

  const lines = [
    {
      waiting: `${holder} holds the primary lease; waiting for a renewal.`,
      beating: `${holder} holds the primary lease; renewed ${secondsUnchanged}s ago.`,
      silent: `${holder} holds the primary lease; no renewal seen for ${secondsUnchanged}s.`,
      released: 'No instance holds the primary lease.',
    }[state],
  ];
  if (position) {
    const writer = position.pod && position.pod !== holder ? ` by ${position.pod}` : '';
    lines.push(`Last reported${writer}: ${describePosition(position)}`);
  }
  if (state === 'beating') {
    lines.push('A beat shows the instance manager is alive, not that PostgreSQL is healthy.');
  }

  return <HeartIcon state={state} beats={seen.beats} lines={lines} />;
}
