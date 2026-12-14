// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrimaryHeartbeat } from './heartbeat';

// What Lease.useGet returns; each test sets it before (re)rendering.
let result: [unknown, unknown] = [null, null];

vi.mock('@kinvolk/headlamp-plugin/lib', () => ({
  K8s: { ResourceClasses: { Lease: { useGet: () => result } } },
}));

function lease(renewTime: string, holderIdentity = 'c-1') {
  return [
    { jsonData: { spec: { holderIdentity, leaseDurationSeconds: 15, renewTime } } },
    null,
  ] as [unknown, unknown];
}

const heart = () => screen.getByRole('img').getAttribute('data-state');
const element = () => <PrimaryHeartbeat name="c" namespace="default" />;

describe('PrimaryHeartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('beats on a renewal and goes silent when renewals stop', () => {
    result = lease('2026-01-01T00:00:00Z');
    const { rerender } = render(element());
    expect(heart()).toBe('waiting');

    result = lease('2026-01-01T00:00:04Z');
    rerender(element());
    expect(heart()).toBe('beating');

    act(() => {
      vi.advanceTimersByTime(17000);
    });
    expect(heart()).toBe('silent');
  });

  it('shows why it cannot beat when the lease is forbidden', () => {
    result = [null, { status: 403 }];
    render(element());
    expect(heart()).toBe('unreadable');
  });

  it('shows nothing when there is no lease', () => {
    result = [null, { status: 404 }];
    render(element());
    expect(screen.queryByRole('img')).toBeNull();
  });
});
