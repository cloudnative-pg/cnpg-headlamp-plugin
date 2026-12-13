// Shared form-state shapes for Klio's path+volume file references, used by both the Server
// (tls.clientCa/tls.serverIdentity) and PluginConfiguration (tls.serverCa/tls.clientIdentity)
// create forms. Restricted to Secret volumes in the form — the CRD accepts any VolumeSource,
// so the YAML override covers CSI and friends.

/** A single file (CA bundle, ...) projected from a Secret volume. */
export interface KlioFileReferenceState {
  secretName: string;
  path: string;
}

/** A TLS cert+key pair projected from a single Secret volume. */
export interface KlioTlsIdentityFormState {
  secretName: string;
  certPath: string;
  keyPath: string;
}
