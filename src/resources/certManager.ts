import { KubeObject, KubeObjectInterface } from '@kinvolk/headlamp-plugin/lib/k8s/cluster';

// Minimal cert-manager models: just enough for the Klio create forms to list existing
// objects (name-conflict checks), create the ones they generate, and check RBAC on them.
// Browsing cert-manager resources is left to the official cert-manager plugin.

export interface CertManagerCertificate extends KubeObjectInterface {
  spec: {
    secretName: string;
    [other: string]: any;
  };
}

export class Certificate extends KubeObject<CertManagerCertificate> {
  static kind = 'Certificate';
  static apiName = 'certificates';
  static apiVersion = 'cert-manager.io/v1';
  static isNamespaced = true;
}

export class Issuer extends KubeObject<KubeObjectInterface> {
  static kind = 'Issuer';
  static apiName = 'issuers';
  static apiVersion = 'cert-manager.io/v1';
  static isNamespaced = true;
}
