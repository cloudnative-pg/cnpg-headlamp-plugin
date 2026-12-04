import { describe, expect, it } from 'vitest';
import {
  deriveKlioServerHealth,
  formatKlioServerHealth,
  groupPodsByServer,
  PodLike,
} from './health';

function pod(status: PodLike['status'], metadata: Partial<PodLike['metadata']> = {}): PodLike {
  return {
    metadata: {
      name: 'server-sample-klio-0',
      namespace: 'default',
      labels: { 'klio.cnpg.io/klio-server': 'server-sample' },
      creationTimestamp: '2026-12-01T10:00:00Z',
      ...metadata,
    },
    status,
  };
}

const ready = { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }] };

function waiting(reason: string, message?: string) {
  return {
    phase: 'Pending',
    conditions: [{ type: 'Ready', status: 'False' }],
    containerStatuses: [{ name: 'server', state: { waiting: { reason, message } } }],
  };
}

describe('deriveKlioServerHealth', () => {
  it('is unknown when pods could not be listed', () => {
    expect(deriveKlioServerHealth(null)).toEqual({ state: 'unknown' });
  });

  it('is not deployed without a pod', () => {
    expect(deriveKlioServerHealth([]).state).toBe('not-deployed');
  });

  it('trusts pod readiness', () => {
    expect(deriveKlioServerHealth([pod(ready)])).toEqual({ state: 'ready' });
  });

  it.each(['CrashLoopBackOff', 'ImagePullBackOff', 'ErrImagePull', 'CreateContainerConfigError'])(
    'fails on %s',
    reason => {
      expect(deriveKlioServerHealth([pod(waiting(reason, 'details'))])).toEqual({
        state: 'failing',
        reason,
        message: 'details',
      });
    }
  );

  it('is still starting while the container is being created (e.g. waiting for a Secret)', () => {
    expect(deriveKlioServerHealth([pod(waiting('ContainerCreating'))])).toEqual({
      state: 'starting',
      reason: 'ContainerCreating',
      message: undefined,
    });
  });

  it('fails when the pod cannot be scheduled (e.g. unbound PVC)', () => {
    const health = deriveKlioServerHealth([
      pod({
        phase: 'Pending',
        conditions: [
          {
            type: 'PodScheduled',
            status: 'False',
            reason: 'Unschedulable',
            message: 'pod has unbound immediate PersistentVolumeClaims',
          },
        ],
      }),
    ]);
    expect(health).toMatchObject({ state: 'failing', reason: 'Unschedulable' });
    expect(formatKlioServerHealth(health)).toBe('Failing: Unschedulable');
  });

  it('prefers the replacement pod over one being deleted during a rollout', () => {
    const old = pod(ready, {
      creationTimestamp: '2026-12-01T09:00:00Z',
      deletionTimestamp: '2026-12-01T10:00:00Z',
    });
    const replacement = pod(waiting('ContainerCreating'), {
      creationTimestamp: '2026-12-01T10:00:01Z',
    });
    expect(deriveKlioServerHealth([old, replacement]).state).toBe('starting');
  });
});

describe('groupPodsByServer', () => {
  it('keys pods by namespace and server label', () => {
    const grouped = groupPodsByServer([
      pod(ready),
      pod(ready, { namespace: 'other' }),
      pod(ready, { labels: {} }),
    ]);
    expect([...grouped.keys()]).toEqual(['default/server-sample', 'other/server-sample']);
  });
});
