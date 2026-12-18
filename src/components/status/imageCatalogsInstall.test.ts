import { describe, expect, it } from 'vitest';
import {
  buildImageCatalogsKubectlApply,
  fetchImageCatalogs,
  parseCatalogManifest,
  parseKustomizationResources,
} from './imageCatalogsInstall';

const KUSTOMIZATION = `apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
- catalog-minimal-trixie.yaml
- catalog-standard-trixie.yaml
`;

const manifest = (name: string) => `apiVersion: postgresql.cnpg.io/v1
kind: ClusterImageCatalog
metadata:
  name: ${name}
spec:
  images:
  - major: 17
    image: ghcr.io/cloudnative-pg/postgresql:17
`;

describe('buildImageCatalogsKubectlApply', () => {
  it('applies the upstream kustomization', () => {
    expect(buildImageCatalogsKubectlApply()).toBe(
      'kubectl apply -k https://github.com/cloudnative-pg/artifacts/image-catalogs?ref=main'
    );
  });
});

describe('parseKustomizationResources', () => {
  it('lists the resource files', () => {
    expect(parseKustomizationResources(KUSTOMIZATION)).toEqual([
      'catalog-minimal-trixie.yaml',
      'catalog-standard-trixie.yaml',
    ]);
  });

  it('rejects anything that is not a plain sibling file', () => {
    for (const entry of ['../evil.yaml', 'https://example.com/x.yaml', 'dir']) {
      expect(() =>
        parseKustomizationResources(`kind: Kustomization\nresources:\n- ${entry}\n`)
      ).toThrow();
    }
  });

  it('rejects documents that are not kustomizations', () => {
    expect(() => parseKustomizationResources('kind: ConfigMap\n')).toThrow();
  });
});

describe('parseCatalogManifest', () => {
  it('accepts a ClusterImageCatalog', () => {
    expect(parseCatalogManifest(manifest('a')).metadata.name).toBe('a');
  });

  it('rejects other kinds', () => {
    expect(() => parseCatalogManifest('kind: Secret\nmetadata:\n  name: x\n')).toThrow();
  });
});

describe('fetchImageCatalogs', () => {
  it('downloads each listed catalog', async () => {
    const fetched: string[] = [];
    const catalogs = await fetchImageCatalogs(async url => {
      fetched.push(url);
      if (url.endsWith('kustomization.yaml')) return KUSTOMIZATION;
      return manifest(url.includes('minimal') ? 'minimal' : 'standard');
    });
    expect(catalogs.map(c => c.metadata.name)).toEqual(['minimal', 'standard']);
    expect(fetched).toHaveLength(3);
  });
});
