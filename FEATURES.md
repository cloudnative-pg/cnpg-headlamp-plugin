# Features

### Clusters

List and detail views, plus a guided creation form.

- The creation form offers **1 / 2 / 3 instance** shortcut cards. The 2-instance card is a cost-efficient HA preset: a primary and one standby with synchronous replication `ANY 1`, `preferred` data durability and **failover quorum**, which are also editable in the form's HA tab. The 3-instance card, which is the form's default, uses `required` durability with failover quorum, and a box under the cards explains the trade-offs of the current choice

- A cluster **status chip** driven only by the operator phase (green healthy, blue in progress such as switchover or upgrade, orange needs attention, red error), plus a separate **backup indicator** (WAL archiving and last backup) in the list and detail pages; both have tooltips explaining the reason and are readable in light and dark themes
- Instance roles and synchronous replication warnings
- Per-instance Postgres logs (filterable, color-coded, live-following)
- A **Logs** tab on the cluster's detail page that merges the structured PostgreSQL logs of every instance into one view:
  - **Insights** tiles with sparklines for failed logins, slow statements, lock waits, and errors & fatals, plus per-instance **activity** bars (volume per time bin, split by severity so warnings aren't hidden by errors)
  - A **log stream** with category chips and live counts (Connections, Internal, Slow statements, WAL, Autovacuum, Constraints, Locks, Server, Replica, App errors, Instance manager), search, instance/severity/time-range filters, sorting, and pagination. Selecting a row opens a side panel (like the per-pod log viewer) with the event, PostgreSQL context (statement, detail, hint, context), parsed fields and the log's JSON, with previous/next stepping
  - The instance manager's own log lines (reconciliation, failover and quorum changes, ...) are merged into the stream under the **Instance manager** category, next to the Postgres records
  - A **Hide internal** switch (on by default) for CloudNativePG's own local sessions (instance manager, metrics exporter, readiness probe), which log a connect and a disconnect every few seconds when `log_connections` is on. They are filed under **Internal**, so the Connections chip counts real client sessions only; the switch shows how many lines it hides and nothing is removed from the logs
  - Live following (pausable; the list holds still while a log is open), and a download of the listed lines as JSON Lines
  - A **container** dropdown, as in the per-pod log viewer (`postgres` by default, plus `bootstrap-controller` and any sidecars such as the Barman Cloud plugin). Other containers' structured log lines use the same stream, with a Logger column in place of the Postgres-specific tiles and categories
  - The slow-statement and lock-wait tiles need the matching Postgres settings (`log_min_duration_statement`, `log_lock_waits`), and connect/disconnect lines need `log_connections`; the failed-logins tile needs none
- A `psql` terminal against the primary or any replica
- A **port-forward** action on each instance in the cluster topology. It opens a dialog (rather than forwarding immediately) that says whether you are connecting to the primary (read/write) or a standby (read-only), starts or stops the forward on a local port, and gives copy-ready connection details for `psql` (plus a Docker one-liner for machines without it) and generic instructions for any other PostgreSQL client (host, port, database, username, password from the `<cluster>-app` Secret, SSL mode, and a connection URI). Active forwards show as a `localhost:<port>` chip on the instance card. The button is disabled for users who can't create `pods/portforward`
- A **Live Metrics** section on the cluster's detail page, scraped from each instance's CNPG Prometheus exporter (port 9187) via the Kubernetes API's pod proxy subresource — no `psql` or exec involved. It is organized into collapsible categories:
  - **Replication & Archiving** (primary only): connected standbys, replication lag, inactive slots, WAL archiving failures, backlog and timing, sync replica counts, plus per-standby and per-slot detail tables
  - **General Health** and **Checkpointing** (switchable per instance via a dropdown): connections, cache hit ratio, database size, blocked and long running queries, deadlocks, checkpoint and restartpoint counts
  - **Database Health**: transaction ID and multixact age, rollback ratio, temp file spill, and extension updates, per database
  - A status strip flags fencing, a pending manual switchover, or available extension updates when applicable. Tiles show an (i) icon with a short description and the underlying `cnpg_*` metric name(s), with an optional automatic refresh interval (15s/30s/60s or off, matched to the exporter's own 30 second refresh cadence)
- A **scale** action on the cluster detail page to change the number of instances (`spec.instances`) from a free number input, with a warning when dropping below 2 instances
- A **PostgreSQL configuration** editor on the cluster's PG Configuration tab: grouped fields for commonly tuned parameters (memory, connections, WAL and checkpoints, workers, timeouts, logging) with tooltips and suggestions, plus free-form rows for any other parameter. Changes are listed before saving, parameters that need a restart are flagged and confirmed, and edits use optimistic locking so a concurrent modification is detected instead of overwritten
- A manual **switchover** action to promote a chosen replica to primary
- **Fencing** support (mirroring `kubectl cnpg fencing on|off`): fence or unfence individual instances from the cluster's instance list, with an extra warning when fencing the primary
- **Hibernation** support (mirroring `kubectl cnpg hibernate on|off`): hibernate a running cluster from its detail page or the cluster list to delete its instance pods while retaining storage, see hibernated clusters clearly marked (with their own summary count) in the list, and rehydrate them from the list
- A **Failover Quorum** card on the detail page's Overview tab, shown while quorum-based failover is active: the synchronous replication method, the number of synchronous standbys required, the reporting primary and the candidate standbys. A shield icon on the page's Status card says on hover that quorum is active, and clicking it goes to the card
- A **primary heartbeat** on the detail page's Primary card: a heart that beats at every renewal of the primary lease and turns grey when no renewal is seen for longer than the lease duration, or when nobody holds it. Its tooltip shows the holder and, from CloudNativePG 1.31, the last reported position (LSN, timeline, state). It needs CloudNativePG 1.30 or later and permission to read `leases`
- **Headlamp map** integration: each Cluster appears on the map as a single node with the CloudNativePG logo, connected to its instance Pods (and from them to their PVCs and Services) instead of showing up as anonymous Pod groups. A badge flags clusters that need attention, and selecting a node opens the full cluster view in the side panel. It is on by default under the "CloudNativePG" source in the map's source picker
- Tabbed creation page (General, PostgreSQL, High Availability, Storage, Backup, YAML preview) with a configuration summary rail, on-demand dry-run validation, custom CNPG-I backup/recovery plugins, and GUC presets — including bootstrapping a new cluster from an existing backup
- Klio backups from the creation page work out of the box: the `pg_hba` entry Klio needs to stream WAL (`local replication all peer map=local`) is added automatically, the PluginConfiguration made for the cluster (same cluster name) is pre-selected, each option shows the name its backups are stored under, and a PluginConfiguration another Cluster already backs up through is refused, since Klio would reject a second cluster streaming under the same name
- A **Fork cluster** action on the cluster detail page and in each row of the cluster list: creates a new cluster in the same namespace by streaming a live `pg_basebackup` from the current one (via `streaming_replica`'s client certificate, no object store needed). Options to keep it as a continuously-streaming, promotable replica cluster instead of a one-shot copy, and to force a single instance regardless of the source's instance count (cheaper, for inspection/testing). The generated spec is shown for review/editing before creation. Plugins (backup plugins such as Barman Cloud or Klio, WAL archivers, and any other) and the in-tree object store are not copied, since a fork sharing the source's archive could break a restore of the source; the page lists the plugins left out so you can add the ones you need

### Poolers (PgBouncer)

List/detail views and a guided creation form.

### Backups

On-demand backups with status tracking, created through a CNPG-I backup plugin configured on the cluster (such as Barman Cloud or Klio) or via volume snapshots (not the deprecated in-tree `barmanObjectStore`).

### Scheduled Backups

- Graphical cron editor (Daily/Weekly/Monthly, plus a raw-text advanced mode) with a humanized schedule description
- A "trigger now" action

### Object Stores

Manage the `ObjectStore` CRs backing the Barman Cloud plugin, with a "referring clusters" section showing which clusters use each store for backup and/or recovery, and a per-server "Recover" action in the recovery window table that opens the creation page pre-filled to restore that server's backups into a new cluster.

### Klio Servers

- Server health, taken from the readiness of the pod the operator runs it in (the Server resource itself reports none): a Status column and a "Ready" count in the list (Ready, Starting, Failing with the reason — e.g. `CrashLoopBackOff`, `ImagePullBackOff`, `Unschedulable` — or Not deployed), and on the detail page a Status row plus a Server Pod section with restarts, node and the pod's recent warning events (e.g. a `FailedMount` for a Secret that doesn't exist yet)
- Create form with sensible defaults: the image defaults to the one the installed Klio operator injects as its sidecar (falling back to a pinned Klio release), and TLS can be generated with cert-manager (self-signed root, separate server and client CAs, server certificate for the Server's Service, following the Klio quickstart) instead of pointing at existing Secrets. The client CA's Issuer is kept so client certificates can be issued from it
- Tier 1 and Tier 2 encryption keys can be generated in the browser (an Age identity plus a random key encrypted with it, as in the Klio quickstart) and stored in a new Secret; the form shows both files with download buttons and requires confirming a copy was stored outside the cluster, since losing them makes backups unrecoverable. Not offered for a read-only server's Tier 2, which must reuse the source server's keys
- Before creating anything, the form checks that none of the generated Secrets, Certificates and Issuers already exist in the namespace, and creation is all-or-nothing: if any object fails, the ones already created are rolled back
- A **Backups** section on the detail page lists the backups the server holds, with their cluster, start time, WAL range and the tiers they are stored in. It runs `klio admin list-backups` in the server pod, so it needs permission to use `pods/exec`

### Klio Client Configs (PluginConfiguration)

- Create form with a picker for Klio Servers in the same namespace that fills in the server address, and a cert-manager option that issues the cluster's client certificate (Common Name `klio@<clusterName>`) from the CA the Klio Server form generated, mounting only the server CA's certificate. Uses the same name-conflict check and all-or-nothing creation as the Server form. Retention is set per tier as the number of latest backups to keep (Klio's `retention.latest`) or a recovery window in days (mutually exclusive) (`retention.recoveryWindowDays`), and the detail page shows it in words (e.g. "Keep a 30-day recovery window")

### Database objects

List/detail/create views for `Database`, `DatabaseRole`, `Publication`, and `Subscription`, each showing reconciliation status.

### Image Catalogs / Cluster Image Catalogs

List and detail views for managing available Postgres operand images.

### Operator status page

- Installed CNPG CRDs and operator pod health
- Detected CNPG-i plugins (e.g. Barman Cloud), with quick access to their logs
- An installation guide for the operator, cert-manager and the Barman Cloud and Klio plugins. CloudNativePG, cert-manager and Barman Cloud can be installed with a copyable `helm` command (namespace and required values included, no `helm repo add` needed) or through the Headlamp App Catalog; Klio is installed with a `helm` command only, since its OCI chart can't be installed from the App Catalog
- The installation guide also shows a copyable `kubectl apply -k` command for the official PostgreSQL ClusterImageCatalogs (minimal, standard and system images) published in the CloudNativePG `artifacts` repository. Running it again refreshes the catalogs to the latest images
