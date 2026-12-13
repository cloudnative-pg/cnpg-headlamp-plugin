[![CloudNativePG](https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/logo/cloudnativepg.svg)](https://cloudnative-pg.io/)

# CNPG Headlamp Plugin

[![Artifact Hub](https://img.shields.io/endpoint?url=https://artifacthub.io/badge/repository/cnpg-headlamp-plugin)](https://artifacthub.io/packages/search?repo=cnpg-headlamp-plugin)

A [Headlamp](https://headlamp.dev/) plugin for managing and visualizing [CloudNativePG](https://cloudnative-pg.io/) (CNPG) resources — Clusters, Poolers, Backups, Scheduled Backups, and Database objects — directly from the Headlamp UI.

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/operator-status.png" alt="Operator status page" width="400"></td>
    <td><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/cluster-list.png" alt="Cluster list" width="400"></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/cluster-detail.png" alt="Cluster detail" width="400"></td>
    <td><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/cluster-form.png" alt="Cluster creation form" width="400"></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/scheduled-backup-list.png" alt="Scheduled backups list" width="400"></td>
    <td><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/database-detail.png" alt="Database detail" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/cluster-map.png" alt="Cluster on the Headlamp map" width="400"></td>
    <td valign="top"><img src="https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/img/cluster-logs.png" alt="Cluster Logs tab" width="400"></td>
  </tr>
 </table>

## Features

- **Clusters**: list/detail views, a guided creation form, instance topology, live Postgres and instance-manager logs, live Prometheus metrics, `psql` terminal, port-forwarding, scale, PostgreSQL configuration editing, switchover, fencing, hibernation, Headlamp map integration, and forking a cluster from a live one
- **Poolers (PgBouncer)**: list/detail views and a guided creation form
- **Backups** and **Scheduled Backups**: on-demand and cron-scheduled backups (through CNPG-I plugins such as Barman Cloud and Klio, or volume snapshots, not the deprecated in-tree `barmanObjectStore`), with a graphical cron editor and a "trigger now" action
- **Object Stores**: manage the `ObjectStore` CRs backing the Barman Cloud plugin, see which clusters use each one, and recover a server's backups into a new cluster
- **Klio** (experimental): create and monitor Klio Servers, list the backups they hold, and create the client configuration that lets a cluster back up to them
- **Database objects**: list/detail/create views for `Database`, `DatabaseRole`, `Publication`, and `Subscription`
- **Image Catalogs / Cluster Image Catalogs**: manage available Postgres operand images
- **Operator status page**: installed CNPG CRDs, operator health, and detected CNPG-i plugins

See [FEATURES.md](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/blob/main/FEATURES.md) for the full, detailed feature list.

## Requirements

- Headlamp >= 0.42 (Desktop, in-cluster, web, or Docker Desktop)
- A Kubernetes cluster with the [CloudNativePG operator](https://cloudnative-pg.io/docs/devel/installation_upgrade) 1.30 or 1.31 installed (the plugin manages CNPG custom resources)

The plugin supports the CloudNativePG minor releases it has been tested with, for as long as CloudNativePG [supports them](https://cloudnative-pg.io/docs/devel/supported_releases/). Other releases may work, but are not supported.

## Installation

### Headlamp Desktop (Plugin Catalog)

1. Open Headlamp and go to the Plugin Catalog
2. Search for `cnpg-headlamp-plugin` and click **Install**
3. Reload the UI (via the notification, or Navigation menu > Reload) — a **CloudNativePG** section appears in the sidebar

### Manual install

1. Download the `cnpg-headlamp-plugin-<version>.tar.gz` archive from the [GitHub Releases](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/releases) page
2. Install it following the [Headlamp plugin installation documentation](https://headlamp.dev/docs/latest/development/plugins/)

### In-Cluster install

Deploy Headlamp together with the plugin using the example manifest in [`deploy/headlamp-with-cnpg.yaml`](https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/deploy/headlamp-with-cnpg.yaml), which is pinned to the latest released plugin version:

```sh
kubectl apply -f https://raw.githubusercontent.com/cloudnative-pg/cnpg-headlamp-plugin/main/deploy/headlamp-with-cnpg.yaml
```

<!-- x-release-please-start-version -->

To install a specific [released plugin version](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/releases), edit the `ghcr.io/cloudnative-pg/cnpg-headlamp-plugin:v0.1.9` image tag in the manifest.

<!-- x-release-please-end -->

Note: with `-in-cluster`, Headlamp authenticates with its own ServiceAccount, so grant it the RBAC permissions described in the [Headlamp in-cluster documentation](https://headlamp.dev/docs/latest/installation/in-cluster/) and generate a login token for your user (`kubectl create token <serviceaccount>`).

## Contributing

See [CONTRIBUTING.md](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/blob/main/CONTRIBUTING.md) for development setup, the live-load
smoke check, and regenerating screenshots.

## Security

See [SECURITY.md](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/blob/main/SECURITY.md) to report a vulnerability.

## License

Licensed under the [Apache License 2.0](https://github.com/cloudnative-pg/cnpg-headlamp-plugin/blob/main/LICENSE).
