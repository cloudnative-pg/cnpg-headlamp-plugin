import { describe, expect, it } from 'vitest';
import {
  buildBarmanHelmInstall,
  buildCertManagerHelmInstall,
  buildCnpgHelmInstall,
} from './helmInstall';

describe('buildCnpgHelmInstall', () => {
  it('installs from the chart repository into a new cnpg-system namespace', () => {
    const command = buildCnpgHelmInstall();
    expect(command).toContain('--repo https://cloudnative-pg.io/charts/');
    expect(command).toContain('helm install cnpg cloudnative-pg');
    expect(command).toContain('--namespace cnpg-system');
    expect(command).toContain('--create-namespace');
  });
});

describe('buildBarmanHelmInstall', () => {
  it('installs the plugin into the operator namespace', () => {
    const command = buildBarmanHelmInstall('cnpg');
    expect(command).toContain('helm install plugin-barman-cloud plugin-barman-cloud');
    expect(command).toContain('--namespace cnpg');
    expect(command).not.toContain('--create-namespace');
    expect(command).toContain('--repo https://cloudnative-pg.io/charts/');
  });

  it('falls back to cnpg-system when the namespace is unknown', () => {
    expect(buildBarmanHelmInstall(null)).toContain('--namespace cnpg-system');
  });
});

describe('buildCertManagerHelmInstall', () => {
  it('installs into a new cert-manager namespace with its CRDs', () => {
    const command = buildCertManagerHelmInstall();
    expect(command).toContain('--repo https://charts.jetstack.io');
    expect(command).toContain('helm install cert-manager cert-manager');
    expect(command).toContain('--namespace cert-manager');
    expect(command).toContain('--create-namespace');
    expect(command).toContain('--set crds.enabled=true');
  });
});

describe('all commands', () => {
  it('do not register a Helm repository', () => {
    for (const command of [
      buildCnpgHelmInstall(),
      buildCertManagerHelmInstall(),
      buildBarmanHelmInstall('x'),
    ]) {
      expect(command).not.toContain('repo add');
    }
  });
});
