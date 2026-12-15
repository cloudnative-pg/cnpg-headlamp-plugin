import { describe, expect, it } from 'vitest';
import {
  buildKlioHelmInstall,
  prometheusStateFromDiscovery,
  shouldEnablePrometheus,
} from './klioInstall';

describe('prometheusStateFromDiscovery', () => {
  it('is present when servicemonitors is listed', () => {
    const body = { resources: [{ name: 'podmonitors' }, { name: 'servicemonitors' }] };
    expect(prometheusStateFromDiscovery({ body })).toBe('present');
  });

  it('is absent when the API group exists without servicemonitors', () => {
    expect(prometheusStateFromDiscovery({ body: { resources: [{ name: 'podmonitors' }] } })).toBe(
      'absent'
    );
  });

  it('is absent on 404 (API group not installed)', () => {
    expect(prometheusStateFromDiscovery({ status: 404 })).toBe('absent');
  });

  it('is unknown on other errors and malformed bodies', () => {
    expect(prometheusStateFromDiscovery({ status: 403 })).toBe('unknown');
    expect(prometheusStateFromDiscovery({})).toBe('unknown');
    expect(prometheusStateFromDiscovery({ body: null })).toBe('unknown');
    expect(prometheusStateFromDiscovery({ body: { resources: 'x' } })).toBe('unknown');
  });
});

describe('shouldEnablePrometheus', () => {
  it('only enables it when the Prometheus Operator is known to be present', () => {
    expect(shouldEnablePrometheus('present')).toBe(true);
    expect(shouldEnablePrometheus('absent')).toBe(false);
    expect(shouldEnablePrometheus('unknown')).toBe(false);
  });
});

describe('buildKlioHelmInstall', () => {
  it('installs the OCI chart into the operator namespace', () => {
    const command = buildKlioHelmInstall({ namespace: 'cnpg', prometheus: false });
    expect(command).toContain('oci://ghcr.io/cloudnative-pg/klio-operator-chart');
    expect(command).toContain('--namespace cnpg');
    expect(command).not.toContain('--version');
    expect(command).toContain('--set prometheus.enable=false');
    expect(command).not.toContain('values.yaml');
  });

  it('falls back to cnpg-system when the namespace is unknown', () => {
    expect(buildKlioHelmInstall({ namespace: null, prometheus: true })).toContain(
      '--namespace cnpg-system'
    );
  });

  it('renders prometheus.enable=true', () => {
    expect(buildKlioHelmInstall({ namespace: 'x', prometheus: true })).toContain(
      '--set prometheus.enable=true'
    );
  });
});
