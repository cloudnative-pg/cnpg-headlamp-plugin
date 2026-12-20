/**
 * The official PostgreSQL ClusterImageCatalogs published in the CloudNativePG `artifacts`
 * repository. They are installed with `kubectl`, since Headlamp can't apply a kustomization.
 */

export const IMAGE_CATALOGS_REPO_URL =
  'https://github.com/cloudnative-pg/artifacts/tree/main/image-catalogs';

export function buildImageCatalogsKubectlApply(): string {
  return 'kubectl apply -k https://github.com/cloudnative-pg/artifacts/image-catalogs?ref=main';
}
