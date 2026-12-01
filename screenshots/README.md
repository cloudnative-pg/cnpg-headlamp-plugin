# Regenerating screenshots

The README screenshots (`img/*.png`) are taken by a script that connects to a running Headlamp Desktop and captures each page (1440x900, light theme; the Logs shot is taller). The data comes from a demo cluster that `screenshots/demo.sh` sets up. The steps below do everything on a throwaway kind cluster.

You need Docker, [kind](https://kind.sigs.k8s.io/), `kubectl`, [Helm](https://helm.sh/), `mise` (Node 26), Headlamp Desktop and a checkout of [CloudNativePG](https://github.com/cloudnative-pg/cloudnative-pg): its `hack/setup-cluster.sh` creates the kind cluster (with volume snapshot support) and installs the operator, cert-manager and the Barman Cloud plugin. It takes about 15 minutes, mostly waiting for the cluster.

This uses your default kubeconfig: the setup adds the context `kind-cnpg-screenshots` and makes it the current one. At the end, switch back with `kubectl config use-context <your previous context>`.

```bash
# 1. From the CloudNativePG checkout: the cluster, the operator built from that checkout,
#    cert-manager and the Barman Cloud plugin
CLUSTER_NAME=cnpg-screenshots ./hack/setup-cluster.sh destroy create load deploy plugin-barman-cloud

# 2. Back in this repository: Klio, the other plugin on the operator status page
helm install klio-operator oci://ghcr.io/cloudnative-pg/klio-operator-chart \
  --namespace cnpg-system --set prometheus.enable=false
kubectl -n cnpg-system rollout status deployment/klio-operator-controller-manager

# 3. The demo cluster, on the storage class that supports snapshots, with some log activity for the Logs tab
./screenshots/demo.sh --storage-class csi-hostpath-sc create

# 4. Build the plugin from this checkout and install it into Headlamp: wait for the first
#    build to finish, then stop it with Ctrl-C (the screenshots don't need watch mode)
mise exec -- npm start
```

The operator status page shows the version of the operator that `load` built from the CloudNativePG checkout, so check out the release you want the screenshots to show (e.g. `git checkout v1.30.2`). To install a published release instead, replace `load deploy` with `-o <version> deploy`.

The screenshots must show the plugin built from this checkout. If you also installed the CNPG plugin from Artifact Hub, remove it from Headlamp first, or the shots may show the released version.

Then, in a second terminal, start Headlamp Desktop with its DevTools port open. Quit it completely first (on macOS, closing the window does not quit it, use Cmd+Q), otherwise the flag is ignored. Opening the DevTools window (F12) is not enough, the script needs the port.

**Step 5.** On macOS:

```bash
open -a Headlamp --args --remote-debugging-port=9222
```

On Linux (AppImage):

```bash
./Headlamp-*.AppImage --remote-debugging-port=9222
```

Then check that it answers:

```bash
curl -s http://localhost:9222/json | head -c 200
```

Back in the first terminal:

```bash
# 6. Take the screenshots; the argument is the cluster name in Headlamp
mise exec -- npm run screenshots -- kind-cnpg-screenshots     # writes img/*.png
# a single shot while iterating:
# mise exec -- node scripts/cdp-screenshots.mjs kind-cnpg-screenshots --only=cluster-logs

# 7. Check img/*.png, then clean up: quit Headlamp and, from the CloudNativePG checkout,
CLUSTER_NAME=cnpg-screenshots ./hack/setup-cluster.sh destroy  # removes the cluster and its context
kubectl config use-context <your previous context>
# (to keep the cluster and only remove the demo: screenshots/demo.sh teardown)
```

Notes:

- The script uses the demo's objects (`cnpg-demo/demo-pg-ha`, `cnpg-demo/demo-db`) when they exist, and otherwise the first item in each list.
- The shots are light. Headlamp's own theme setting wins over your OS, so if it is set to Dark the script stops and asks you to change it (Settings > General > Theme: Light or Use system). `SCREENSHOTS_THEME=dark` takes dark shots instead. Other settings: `CDP_URL`, `HEADLAMP_CLUSTER`, `SCREENSHOTS_WIDTH`, `SCREENSHOTS_HEIGHT`, `SCREENSHOTS_SCALE`, `OUT_DIR`.
- The Logs shot covers everything the cluster has logged so far, so take it soon after `demo.sh create`, while the log is short. On an older demo, run `screenshots/demo.sh teardown` and then `create` again first.
- Headlamp lists every cluster in your kubeconfig. The script only visits the cluster you name.

## The demo environment

`screenshots/demo.sh` sets up the demo behind the screenshots, adds log activity to it, and removes it:

```bash
screenshots/demo.sh create                       # namespace cnpg-demo: Cluster demo-pg-ha (3 instances), Pooler, Database, ScheduledBackup
screenshots/demo.sh --context kind-demo create   # same, in another kubectl context
screenshots/demo.sh --storage-class NAME create  # instead of the default storage class
screenshots/demo.sh traffic -r 6 -i 30           # more log activity: 6 rounds, 30 seconds apart
screenshots/demo.sh traffic locks errors         # only some stages
screenshots/demo.sh teardown                     # delete the demo
screenshots/demo.sh --help                       # all options and stages
```

`create` applies [`screenshots/cnpg-demo.yaml`](screenshots/cnpg-demo.yaml), waits until the cluster is healthy and adds sample data to `demo-db`. (Without the VolumeSnapshot CRD, as on a plain kind cluster, the operator rejects the demo's scheduled backup, so `create` leaves it out and the scheduled-backup screenshot is empty.) Then it runs one round of log activity so the cluster's **Logs** tab has content: logins and failed logins, slow queries, constraint errors, application errors (permission denied, timeouts, syntax errors), lock waits and a deadlock, WAL and checkpoints, autovacuum, replica reconnects and config reloads. Use `-r 0` to skip it.

`create` never reuses a demo: if the `cnpg-demo` namespace already exists, it stops. Run `teardown` first, or `traffic` to add more log activity to the existing demo. `teardown` only deletes a namespace that `create` labeled. `create` makes a whole cluster, so check the context it prints first.
