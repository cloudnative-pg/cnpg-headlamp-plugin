# Features

### Clusters

List and detail views, plus a guided creation form.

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
- Leader-election **lease** details (holder, acquire/renew time, duration, transitions) alongside the cluster's main info
- **Headlamp map** integration: each Cluster appears on the map as a single node with the CloudNativePG logo, connected to its instance Pods (and from them to their PVCs and Services) instead of showing up as anonymous Pod groups. A badge flags clusters that need attention, and selecting a node opens the full cluster view in the side panel. It is on by default under the "CloudNativePG" source in the map's source picker
- Tabbed creation page (General, PostgreSQL, High Availability, Storage, Backup, YAML preview) with a configuration summary rail, on-demand dry-run validation, custom CNPG-I backup/recovery plugins, and GUC presets — including bootstrapping a new cluster from an existing backup
- A **Fork cluster** action on the cluster detail page and in each row of the cluster list: creates a new cluster in the same namespace by streaming a live `pg_basebackup` from the current one (via `streaming_replica`'s client certificate, no object store needed). Options to keep it as a continuously-streaming, promotable replica cluster instead of a one-shot copy, and to force a single instance regardless of the source's instance count (cheaper, for inspection/testing). The generated spec is shown for review/editing before creation. Backup configuration (backup plugins such as Barman Cloud or Klio, WAL archivers, the in-tree object store) is not copied — the fork shares the source's system identifier and would otherwise write into the source's backup archive — and the page says what was left out

### Poolers (PgBouncer)

List/detail views and a guided creation form.

### Backups

On-demand backups with status tracking, created against the Barman Cloud plugin or via volume snapshots (not the deprecated in-tree `barmanObjectStore`).

### Scheduled Backups

- Graphical cron editor (Daily/Weekly/Monthly, plus a raw-text advanced mode) with a humanized schedule description
- A "trigger now" action

### Object Stores

Manage the `ObjectStore` CRs backing the Barman Cloud plugin, with a "referring clusters" section showing which clusters use each store for backup and/or recovery, and a per-server "Recover" action in the recovery window table that opens the creation page pre-filled to restore that server's backups into a new cluster.

### Database objects

List/detail/create views for `Database`, `DatabaseRole`, `Publication`, and `Subscription`, each showing reconciliation status.

### Image Catalogs / Cluster Image Catalogs

List and detail views for managing available Postgres operand images.

### Operator status page

- Installed CNPG CRDs and operator pod health
- Detected CNPG-i plugins (e.g. Barman Cloud), with quick access to their logs
