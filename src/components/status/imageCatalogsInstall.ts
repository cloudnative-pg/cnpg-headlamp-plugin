/**
 * Installs the official PostgreSQL ClusterImageCatalogs published in the CloudNativePG
 * `artifacts` repository. Headlamp can't evaluate a kustomization, but this one is only a flat
 * list of plain manifests, so the plugin reads the `resources:` list itself and applies each file.
 * Users who prefer a terminal (or whose cluster can't reach GitHub from the browser) get the
 * equivalent `kubectl apply -k` command.
 */

import { load } from 'js-yaml';

const RAW_BASE = 'https://raw.githubusercontent.com/cloudnative-pg/artifacts/main/image-catalogs';

export const IMAGE_CATALOGS_KUSTOMIZATION_URL = `${RAW_BASE}/kustomization.yaml`;
export const IMAGE_CATALOGS_REPO_URL =
  'https://github.com/cloudnative-pg/artifacts/tree/main/image-catalogs';

export function buildImageCatalogsKubectlApply(): string {
  return 'kubectl apply -k https://github.com/cloudnative-pg/artifacts/image-catalogs?ref=main';
}

/** Returns the manifest file names listed under `resources:`; throws when the document isn't a
 *  kustomization or lists anything but plain local files. */
export function parseKustomizationResources(text: string): string[] {
  const doc = load(text) as { kind?: unknown; resources?: unknown } | null;
  if (!doc || doc.kind !== 'Kustomization' || !Array.isArray(doc.resources)) {
    throw new Error('Unexpected kustomization format');
  }
  return doc.resources.map(entry => {
    // Only sibling files: refuse remote bases, directories and path traversal.
    if (typeof entry !== 'string' || !/^[\w.-]+\.ya?ml$/.test(entry)) {
      throw new Error(`Unsupported kustomization resource: ${String(entry)}`);
    }
    return entry;
  });
}

export interface CatalogManifest {
  apiVersion: string;
  kind: string;
  metadata: { name: string };
  [key: string]: unknown;
}

/** Parses a downloaded manifest, accepting only a ClusterImageCatalog. */
export function parseCatalogManifest(text: string): CatalogManifest {
  const doc = load(text) as Partial<CatalogManifest> | null;
  if (!doc || doc.kind !== 'ClusterImageCatalog' || !doc.metadata?.name) {
    throw new Error('Unexpected manifest: not a ClusterImageCatalog');
  }
  return doc as CatalogManifest;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Fetching ${url} failed: ${response.status} ${response.statusText}`);
  }
  return response.text();
}

/** Downloads every catalog listed by the upstream kustomization. Nothing is applied here, so a
 *  failed download never leaves the cluster half-installed. */
export async function fetchImageCatalogs(
  fetchTextFn: (url: string) => Promise<string> = fetchText
): Promise<CatalogManifest[]> {
  const files = parseKustomizationResources(await fetchTextFn(IMAGE_CATALOGS_KUSTOMIZATION_URL));
  return Promise.all(
    files.map(async file => parseCatalogManifest(await fetchTextFn(`${RAW_BASE}/${file}`)))
  );
}
