import { describe, expect, it } from 'vitest';
import { buildImageCatalogsKubectlApply } from './imageCatalogsInstall';

describe('buildImageCatalogsKubectlApply', () => {
  it('applies the upstream kustomization', () => {
    expect(buildImageCatalogsKubectlApply()).toBe(
      'kubectl apply -k https://github.com/cloudnative-pg/artifacts/image-catalogs?ref=main'
    );
  });
});
