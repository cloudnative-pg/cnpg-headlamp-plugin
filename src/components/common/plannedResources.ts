// Helpers for create forms that submit more than one object (a Klio Server or
// PluginConfiguration plus the Secrets and cert-manager objects generated for it): checking
// that none of the names are already taken, and creating them all-or-nothing.

/** The subset of a manifest these helpers look at. */
export interface PlannedResource {
  kind: string;
  metadata: { name: string; namespace?: string };
  spec?: { secretName?: string; [other: string]: any };
}

/** Names already present in the target namespace, per kind. `null` when unknown (still
 *  loading, or the list failed, e.g. no RBAC or cert-manager not installed). */
export type ExistingNames = Record<string, Set<string> | null>;

/**
 * Every (kind, name) pair the planned resources will occupy. A cert-manager Certificate also
 * occupies its `spec.secretName`: cert-manager writes to that Secret whether or not it already
 * exists, so a same-named Secret would be silently overwritten.
 */
export function occupiedNames(resources: PlannedResource[]): { kind: string; name: string }[] {
  const names: { kind: string; name: string }[] = [];
  for (const resource of resources) {
    names.push({ kind: resource.kind, name: resource.metadata.name });
    if (resource.kind === 'Certificate' && resource.spec?.secretName) {
      names.push({ kind: 'Secret', name: resource.spec.secretName });
    }
  }
  return names;
}

/** One validation error per planned name that already exists in the namespace. */
export function findNameConflicts(resources: PlannedResource[], existing: ExistingNames): string[] {
  const seen = new Set<string>();
  const errors: string[] = [];
  for (const { kind, name } of occupiedNames(resources)) {
    const id = `${kind}/${name}`;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    if (existing[kind]?.has(name)) {
      errors.push(`${kind} "${name}" already exists in this namespace — pick another name.`);
    }
  }
  return errors;
}

/** What a resource class must offer to take part in `createAllOrNothing`. */
export interface CreatableClass {
  apiEndpoint: {
    post: (body: any, queryParams?: Record<string, string>) => Promise<any>;
    delete: (...args: any[]) => Promise<any>;
  };
}

export interface PlannedCreate {
  resource: PlannedResource;
  cls: CreatableClass;
}

/**
 * Creates the resources in order. Nothing pre-existing is ever reused or overwritten (a 409
 * fails the whole operation), and if any create fails, the ones already created by this call
 * are deleted again, in reverse order, so a retry starts from a clean namespace. With
 * `dryRun`, every create is a server-side dry-run and nothing needs undoing.
 */
export async function createAllOrNothing(plan: PlannedCreate[], dryRun = false): Promise<void> {
  const created: PlannedCreate[] = [];
  try {
    for (const item of plan) {
      await item.cls.apiEndpoint.post(item.resource, dryRun ? { dryRun: 'All' } : undefined);
      created.push(item);
    }
  } catch (err) {
    if (!dryRun) {
      for (const item of created.reverse()) {
        try {
          await item.cls.apiEndpoint.delete(
            item.resource.metadata.namespace,
            item.resource.metadata.name
          );
        } catch {
          // Best effort: the original error is the one worth reporting.
        }
      }
    }
    const resource = plan[created.length]?.resource;
    const what = resource ? `${resource.kind} "${resource.metadata.name}"` : 'resource';
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Creating ${what} failed: ${message}` +
        (!dryRun && created.length > 0 ? ' (objects created before it were rolled back)' : '')
    );
  }
}
